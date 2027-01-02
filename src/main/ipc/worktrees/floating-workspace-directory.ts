import { constants as fsConstants } from 'node:fs'
import { access, mkdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { MarkdownDocument } from '../../../shared/file-listing/file-document'
import { isMarkdownDocumentName } from '../../../shared/file-listing/markdown-document-paths'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { FloatingTerminalCwdRequest } from '../../../shared/ui-chrome/ui-chrome-types'
import { resolveFloatingWorkspacePath } from '../../persistence/restoring-sessions/floating-workspace-normalization'

type FloatingTerminalSettings = Pick<GlobalSettings, 'floatingTerminalTrustedCwds'>
type FloatingWorkspaceSettings = FloatingTerminalSettings &
  Partial<Pick<GlobalSettings, 'floatingTerminalCwd'>>

const FLOATING_WORKSPACE_DIRNAME = 'floating-workspace'

function resolveFloatingWorkspaceInput(input: string): string {
  // Headless runtime uses this path resolver without an Electron app.
  return resolveFloatingWorkspacePath(input, getAppEnvironment().getPath('home'))
}

async function canonicalizeAccessibleDirectory(dirPath: string): Promise<string | null> {
  try {
    const dirStats = await stat(dirPath)
    if (!dirStats.isDirectory()) {
      return null
    }
    await access(dirPath, fsConstants.R_OK | fsConstants.X_OK)
    return path.resolve(await realpath(dirPath))
  } catch {
    return null
  }
}

function getTrustedFloatingWorkspaceDirectories(settings: FloatingTerminalSettings): Set<string> {
  return new Set(
    (settings.floatingTerminalTrustedCwds ?? [])
      .map((trustedPath) => trustedPath.trim())
      .filter((trustedPath) => trustedPath.length > 0)
      .map(resolveFloatingWorkspaceInput)
  )
}

function isTrustedFloatingWorkspaceDirectory(
  canonicalDirPath: string,
  settings: FloatingTerminalSettings
): boolean {
  return getTrustedFloatingWorkspaceDirectories(settings).has(path.resolve(canonicalDirPath))
}

/** Default folder for floating Markdown documents. */
export function getDefaultFloatingWorkspacePath(): string {
  // Headless runtime uses this resolver too.
  return path.join(getAppEnvironment().getPath('userData'), FLOATING_WORKSPACE_DIRNAME)
}

type ResolvedHome = { home: string; real: string }
let resolvedHomeCache: ResolvedHome | null = null

/** Home as spelled and as resolved through any link (e.g. /home -> /var/home), resolved once per home. */
async function resolvedHome(): Promise<ResolvedHome> {
  const home = path.resolve(getAppEnvironment().getPath('home'))
  if (resolvedHomeCache?.home !== home) {
    let real = home
    try {
      real = path.resolve(await realpath(home))
    } catch {
      // An unreadable home keeps its spelled path.
    }
    resolvedHomeCache = { home, real }
  }
  return resolvedHomeCache
}

/** A folder above home (such as `/`) was never what trusting a cwd meant; home itself, trusted explicitly, is. */
function isAboveHomeDirectory(dir: string, { home: spelled, real }: ResolvedHome): boolean {
  const fold = (value: string): string =>
    process.platform === 'linux' ? value : value.toLowerCase()
  return [spelled, real].some((home) => {
    const rel = path.relative(fold(dir), fold(home))
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
  })
}

/** Roots the floating workspace owns for file access; an untrusted cwd, or one above home, adds none. */
export async function getFloatingWorkspaceFileRoots(store: {
  getSettings(): FloatingWorkspaceSettings
}): Promise<{
  extraRoots: string[]
  exactRoots: string[]
}> {
  const settings = store.getSettings()
  const configuredPath =
    typeof settings.floatingTerminalCwd === 'string' ? settings.floatingTerminalCwd.trim() : ''
  // Canonical home: trust entries are canonical, so `~` must expand to the spelling they store.
  const home = configuredPath ? await resolvedHome() : null
  const cwd = home && resolveFloatingWorkspacePath(configuredPath, home.real)
  return {
    extraRoots: [getDefaultFloatingWorkspacePath()],
    // Exact: trusted entries are canonical, so a trusted cwd later replaced by a link fails closed.
    exactRoots:
      home &&
      cwd &&
      isTrustedFloatingWorkspaceDirectory(cwd, settings) &&
      !isAboveHomeDirectory(cwd, home)
        ? [cwd]
        : []
  }
}

export async function ensureDefaultFloatingWorkspacePath(): Promise<string> {
  const cwd = getDefaultFloatingWorkspacePath()
  await mkdir(cwd, { recursive: true })
  return cwd
}

export async function resolveFloatingTerminalCwd(
  store: { getSettings(): FloatingTerminalSettings },
  args?: FloatingTerminalCwdRequest
): Promise<string> {
  const configuredPath = typeof args?.path === 'string' ? args.path.trim() : ''
  if (!configuredPath) {
    return args?.requireTrusted === true
      ? ensureDefaultFloatingWorkspacePath()
      : resolveFloatingWorkspaceInput('~')
  }

  const cwd = resolveFloatingWorkspaceInput(configuredPath)
  const canonicalCwd = await canonicalizeAccessibleDirectory(cwd)
  if (!canonicalCwd) {
    return ensureDefaultFloatingWorkspacePath()
  }

  // Only picker-approved directories may become terminal cwd.
  if (isTrustedFloatingWorkspaceDirectory(canonicalCwd, store.getSettings())) {
    return canonicalCwd
  }

  return args?.requireTrusted === true ? ensureDefaultFloatingWorkspacePath() : cwd
}

export async function trustFloatingWorkspaceDirectory(
  store: {
    getSettings(): FloatingTerminalSettings
    updateSettings?: (updates: Partial<GlobalSettings>) => unknown
  },
  dirPath: string
): Promise<void> {
  const resolvedDir = resolveFloatingWorkspaceInput(dirPath)
  const canonicalDir = await canonicalizeAccessibleDirectory(resolvedDir)
  if (!canonicalDir) {
    return
  }
  if (!store.updateSettings) {
    throw new Error('Settings store does not support updates')
  }
  // Why spelling only for existing entries: re-resolving them would re-point a trusted folder since swapped for a link.
  const trustedDirectories = getTrustedFloatingWorkspaceDirectories(store.getSettings())
  trustedDirectories.add(canonicalDir)
  store.updateSettings({
    floatingTerminalTrustedCwds: [...trustedDirectories]
  })
}

export async function resolveFloatingMarkdownDocument(
  filePath: string,
  directory?: string
): Promise<MarkdownDocument> {
  if (!path.isAbsolute(filePath) || filePath.includes('\0')) {
    throw new Error('Markdown document path must be absolute')
  }
  const resolvedFile = path.resolve(filePath)
  const fileStats = await stat(resolvedFile)
  if (!fileStats.isFile()) {
    throw new Error('Selected path is not a file')
  }
  const canonicalFile = path.resolve(await realpath(resolvedFile))
  const basename = path.basename(canonicalFile)
  if (!isMarkdownDocumentName(basename)) {
    throw new Error('Selected file must be a Markdown document')
  }
  const extension = path.extname(basename)
  const name = extension ? basename.slice(0, -extension.length) : basename
  const relativePath = await resolveMarkdownRelativePath(canonicalFile, basename, directory)
  return {
    filePath: canonicalFile,
    relativePath,
    basename,
    name
  }
}

async function resolveMarkdownRelativePath(
  canonicalFile: string,
  basename: string,
  directory?: string
): Promise<string> {
  const trimmedDir = typeof directory === 'string' ? directory.trim() : ''
  if (!trimmedDir || !path.isAbsolute(trimmedDir) || trimmedDir.includes('\0')) {
    return basename
  }
  let baseDir = path.resolve(trimmedDir)
  try {
    baseDir = path.resolve(await realpath(baseDir))
  } catch {
    // Keep resolved spelling if the optional directory does not exist yet.
  }
  const relative = path.relative(baseDir, canonicalFile)
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return basename
  }
  return relative.split(path.sep).join('/')
}
