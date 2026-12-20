import { createHash } from 'node:crypto'
import { access, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { resolveAbsoluteDirOverride } from '../../../shared/file-access/absolute-dir-override'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { writeFileAtomicallyAsync } from '../../filesystem/atomic-file-publication-async'
import { grantCodexProjectTrustOffMain } from '../../codex/trust/project-trust/codex-project-trust-worker-client'
import { runExclusivelyForCodexTrustConfig } from '../../codex/trust/toml/codex-trust-config-mutation-queue'
import { canonicalizeAgentTrustPathAsync as canonicalize } from './agent-trust-path-canonicalization'
import { recordMioCreatedAntigravityTrust } from './antigravity-workspace-trust-ownership'
import type { TuiAgentConfig } from '../../../shared/agent-launch/catalog/tui-agent-config-types'
import { cursorWorkspaceSlug } from '../../../shared/agent-launch/cursor-workspace-slug'

export type AgentTrustPreset = NonNullable<TuiAgentConfig['preflightTrust']>

async function pathExistsAsync(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

// Prewrite workspace trust so first-launch menus cannot consume a drafted URL as input.
// Trust artifacts preserve the agent’s approval and sandbox policy.

export async function markCursorWorkspaceTrusted(
  workspacePath: string,
  home: string
): Promise<void> {
  const absPath = await canonicalize(workspacePath)
  const slug = cursorWorkspaceSlug(absPath)
  if (!slug) {
    return
  }
  const trustDir = join(home, '.cursor', 'projects', slug)
  const trustFile = join(trustDir, '.workspace-trusted')
  if (await pathExistsAsync(trustFile)) {
    return
  }
  await mkdir(trustDir, { recursive: true })
  const payload = JSON.stringify(
    { trustedAt: new Date().toISOString(), workspacePath: absPath },
    null,
    2
  )
  await writeFileAtomicallyAsync(trustFile, `${payload}\n`)
}

export async function markCopilotFolderTrusted(
  workspacePath: string,
  home: string,
  env?: Record<string, string | undefined>
): Promise<void> {
  const absPath = await canonicalize(workspacePath)
  const configDir = resolveAbsoluteDirOverride(
    readEnvironmentVariable(env ?? {}, 'COPILOT_HOME'),
    join(home, '.copilot')
  )
  const configPath = join(configDir, 'config.json')
  let originalText: string | null = null
  let config: Record<string, unknown> = {}
  try {
    const raw = (await readFile(configPath, 'utf-8')).replace(/^\uFEFF/, '')
    const errors: ParseError[] = []
    const parsed: unknown = parseJsonc(raw, errors, { allowTrailingComma: true })
    if (errors.length > 0 || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      console.warn(`[agent-trust] skipping unparseable Copilot config at ${configPath}`)
      return
    }
    originalText = raw
    config = Object.fromEntries(Object.entries(parsed))
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      console.warn(
        `[agent-trust] skipping unreadable Copilot config at ${configPath}${code ? ` (${code})` : ''}`
      )
      return
    }
  }
  const existing = Array.isArray(config.trustedFolders) ? config.trustedFolders : []
  const normalizedExisting = await Promise.all(
    existing.map((entry) =>
      typeof entry === 'string' ? canonicalize(entry) : Promise.resolve(null)
    )
  )
  if (normalizedExisting.includes(absPath)) {
    return
  }
  const next = [...existing.filter((e) => typeof e === 'string'), absPath]
  let serialized: string
  if (originalText === null) {
    serialized = `${JSON.stringify({ trustedFolders: next }, null, 2)}\n`
  } else {
    const canAppendInPlace =
      Array.isArray(config.trustedFolders) &&
      config.trustedFolders.every((entry) => typeof entry === 'string')
    const formattingOptions = { insertSpaces: true, tabSize: 2 }
    const edits = canAppendInPlace
      ? modify(originalText, ['trustedFolders', -1], absPath, {
          formattingOptions,
          isArrayInsertion: true
        })
      : modify(originalText, ['trustedFolders'], next, { formattingOptions })
    const edited = applyEdits(originalText, edits)
    serialized = edited.endsWith('\n') ? edited : `${edited}\n`
  }
  await mkdir(configDir, { recursive: true })
  // Copilot tokens require owner-only permissions, including on shared SSH hosts.
  await writeFileAtomicallyAsync(configPath, serialized, { mode: 0o600 })
}

/**
 * Antigravity trust is exact-path; parent entries do not cover new child workspaces.
 * `guestPath` is the path a WSL agent sees, which this host cannot canonicalize.
 */
export async function markAntigravityWorkspaceTrusted(
  workspacePath: string,
  home: string,
  guestPath?: string
): Promise<void> {
  const absPath = guestPath ?? (await canonicalize(workspacePath))
  const configDir = join(home, '.gemini', 'antigravity-cli')
  const configPath = join(configDir, 'settings.json')
  let config: Record<string, unknown> = {}
  try {
    const raw = await readFile(configPath, 'utf-8')
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      config = Object.fromEntries(Object.entries(parsed))
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      // Preserve corrupt user settings; the agent can repair them after manual trust approval.
      return
    }
  }
  const existing = Array.isArray(config.trustedWorkspaces) ? config.trustedWorkspaces : []
  const normalizedExisting = await Promise.all(
    existing.map((entry) =>
      typeof entry === 'string' ? canonicalize(entry) : Promise.resolve(null)
    )
  )
  if (normalizedExisting.includes(absPath)) {
    return
  }
  config.trustedWorkspaces = [...existing.filter((e) => typeof e === 'string'), absPath]
  await mkdir(configDir, { recursive: true, mode: 0o700 })
  await writeFileAtomicallyAsync(configPath, `${JSON.stringify(config, null, 2)}\n`)
  await recordMioCreatedAntigravityTrust(configPath, workspacePath, absPath)
}

/** Kimi Code 2.3.1 keeps one exact-folder record per cwd (workspaceTrust/trustRecord.ts). */
export async function markKimiWorkspaceTrusted(
  workspacePath: string,
  kimiHome: string
): Promise<void> {
  // Kimi keys on process.cwd(): physical on POSIX, the spawn path as given on Windows.
  const root =
    process.platform === 'win32' ? resolve(workspacePath) : await canonicalize(workspacePath)
  const trustFile = join(kimiHome, 'workspace-trust', kimiWorkspaceTrustKey(root))
  if (await pathExistsAsync(trustFile)) {
    return
  }
  await mkdir(dirname(trustFile), { recursive: true, mode: 0o700 })
  await writeFileAtomicallyAsync(trustFile, JSON.stringify({ root, trustedAt: Date.now() }), {
    mode: 0o600
  })
}

/** Mirrors Kimi's trustKey: canonicalWorkspaceRoot then encodeWorkDirKey (workdir-slug.ts). */
function kimiWorkspaceTrustKey(root: string): string {
  const slashed = root.replaceAll('\\', '/')
  const trimmed = slashed.replace(/\/+$/, '')
  const normalized = /^(?:[A-Za-z]:\/|\/\/)/.test(slashed) ? trimmed.toLowerCase() : trimmed
  const slug = (normalized.split('/').pop() ?? '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 40)
    .replaceAll(/^-+|-+$/g, '')
  const name = slug === '' || slug === '.' || slug === '..' ? 'workspace' : slug
  const hash = createHash('sha256').update(normalized).digest('hex').slice(0, 12)
  return `wd_${name}_${hash}`
}

/** Lock configs in hook-installer order: managed runtime home before system home. */
export function markCodexProjectTrusted(
  workspacePath: string,
  configFiles: readonly string[]
): Promise<void> {
  // Serialize with hook installs so their capture/restore cannot overwrite the trust grant (#16441).
  const write = configFiles.reduceRight<() => Promise<void>>(
    (inner, configFile) => () => runExclusivelyForCodexTrustConfig(configFile, inner),
    () => grantCodexProjectTrustOffMain(configFiles, workspacePath)
  )
  return write()
}
