import { serializeClaudeAgentViewConfig } from './agent-view-config-lock'
import {
  ownership,
  markerName,
  planClaudeAgentViewInstall,
  planClaudeAgentViewDisable,
  withoutOwnedBinding
} from './agent-view-binding-plan'
import { dirname, join, posix } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import type { SFTPWrapper } from 'ssh2'
import type { HooksConfig } from '../../agent-hooks/installation/configuration/hook-config-schema'
import {
  readHooksJsonAsync,
  parseHooksJsonText,
  readHooksJsonWithRawAsync
} from '../../agent-hooks/installation/configuration/hooks-json-read'
import { writeHooksJsonAsync } from '../../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  claudeAgentViewChord,
  parseClaudeAgentViewBindings,
  serializeClaudeAgentViewBindings
} from './agent-view-keybindings'
import {
  readHooksJsonRemote,
  writeHooksJsonRemote
} from '../../agent-hooks/installation/configuration/hooks-json-remote'
import { readTextFileRemote } from '../../agent-hooks/installation/remote/hook-text-files-remote'
import { renamePlain } from '../../agent-hooks/installation/remote/hook-sftp-operations'
import { CLAUDE_AGENT_VIEW_PLUGIN } from '../../../shared/agent-hook-listener/providers/claude/view/claude-agent-view'

// Called only after the user opts in; a surviving marker remembers deletions and edited chords.
export async function installClaudeAgentView(configPath: string): Promise<boolean> {
  const configDir = dirname(configPath)
  const keybindings = join(configDir, 'keybindings.json')
  const { raw } = await readHooksJsonWithRawAsync(keybindings)
  const config =
    raw === null ? await readHooksJsonAsync(keybindings) : parseClaudeAgentViewBindings(raw)
  if (!config) {
    return false
  }
  const marker = join(configDir, markerName)
  const legacyRoot = join(configDir, 'skills', CLAUDE_AGENT_VIEW_PLUGIN)
  const legacy = await readHooksJsonAsync(join(legacyRoot, '.claude-plugin', 'mio-managed.json'))
  if (legacy?.owner === ownership.owner) {
    await writeHooksJsonAsync(marker, { ...legacy, setup: 'attempted' })
    await rm(legacyRoot, { recursive: true, force: true })
    return claudeAgentViewChord(raw ?? '') !== undefined
  }
  const markerSnapshot = await readHooksJsonWithRawAsync(marker)
  const previous = markerSnapshot.raw === null ? undefined : markerSnapshot.config
  const plan = planClaudeAgentViewInstall(raw, config, previous)
  if (plan.marker) {
    await writeHooksJsonAsync(marker, plan.marker)
    await writeHooksJsonAsync(keybindings, plan.config, {
      serialized: serializeClaudeAgentViewBindings(raw, plan.config)
    })
  }
  return plan.supported
}

export async function removeClaudeAgentView(configPath: string): Promise<void> {
  const configDir = dirname(configPath)
  const root = join(configDir, 'skills', CLAUDE_AGENT_VIEW_PLUGIN)
  const legacy = await readHooksJsonAsync(join(root, '.claude-plugin', 'mio-managed.json'))
  const markerPath = join(configDir, markerName)
  const marker = legacy?.owner === ownership.owner ? legacy : await readHooksJsonAsync(markerPath)
  if (marker?.owner !== ownership.owner) {
    return
  }
  const keybindings = join(configDir, 'keybindings.json')
  const { raw } = await readHooksJsonWithRawAsync(keybindings)
  const config =
    raw === null ? await readHooksJsonAsync(keybindings) : parseClaudeAgentViewBindings(raw)
  const plan = planClaudeAgentViewDisable(config, marker)
  await writeHooksJsonAsync(markerPath, plan.marker)
  if (plan.config && JSON.stringify(config) !== JSON.stringify(plan.config)) {
    await writeHooksJsonAsync(keybindings, plan.config, {
      serialized: serializeClaudeAgentViewBindings(raw, plan.config)
    })
  }
  if (legacy?.owner === ownership.owner) {
    await rm(root, { recursive: true, force: true })
  }
}

function retirementMarker(
  previous: HooksConfig | null,
  legacy: HooksConfig,
  config: HooksConfig | null
): HooksConfig {
  const removed = config && withoutOwnedBinding(config, legacy)
  return {
    ...(previous?.owner === ownership.owner ? previous : { ...legacy, setup: 'attempted' }),
    ...(config && JSON.stringify(config) !== JSON.stringify(removed) ? { setup: 'pending' } : {}),
    cleanupPending: !config
  }
}

export function refreshClaudeAgentView(configPath: string): Promise<void> {
  return serializeClaudeAgentViewConfig(configPath, () => retireLegacyClaudeAgentView(configPath))
}

async function retireLegacyClaudeAgentView(configPath: string): Promise<void> {
  const configDir = dirname(configPath)
  const root = join(configDir, 'skills', CLAUDE_AGENT_VIEW_PLUGIN)
  const legacy = parseHooksJsonText(
    await readFile(join(root, '.claude-plugin', 'mio-managed.json'), 'utf8').catch(() => '{}')
  )
  const markerPath = join(configDir, markerName)
  const previous = parseHooksJsonText(await readFile(markerPath, 'utf8').catch(() => '{}'))
  const marker =
    legacy?.owner === ownership.owner ? legacy : previous?.cleanupPending === true ? previous : null
  if (marker?.owner !== ownership.owner) {
    return
  }
  const keybindings = join(configDir, 'keybindings.json')
  const raw = await readFile(keybindings, 'utf8').catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    console.warn('[agent-hooks] Claude agent view binding cleanup deferred', error)
    return undefined
  })
  const config = raw === undefined ? null : parseClaudeAgentViewBindings(raw)
  await writeHooksJsonAsync(markerPath, retirementMarker(previous, marker, config))
  if (config && raw !== undefined) {
    const next = withoutOwnedBinding(config, marker)
    if (JSON.stringify(config) !== JSON.stringify(next)) {
      await writeHooksJsonAsync(keybindings, next, {
        serialized: serializeClaudeAgentViewBindings(raw, next)
      })
    }
  }
  if (legacy?.owner === ownership.owner) {
    await rm(root, { recursive: true, force: true })
  }
}

export async function removeClaudeAgentViewRemote(
  sftp: SFTPWrapper,
  configPath: string
): Promise<void> {
  const configDir = posix.dirname(configPath)
  const root = posix.join(configDir, 'skills', CLAUDE_AGENT_VIEW_PLUGIN)
  const legacy = await readHooksJsonRemote(
    sftp,
    posix.join(root, '.claude-plugin', 'mio-managed.json')
  )
  const markerPath = posix.join(configDir, markerName)
  const previous = await readHooksJsonRemote(sftp, markerPath)
  const marker =
    legacy?.owner === ownership.owner ? legacy : previous?.cleanupPending === true ? previous : null
  if (marker?.owner !== ownership.owner) {
    return
  }
  const keybindings = posix.join(configDir, 'keybindings.json')
  const raw = await readTextFileRemote(sftp, keybindings).catch((error: unknown) => {
    console.warn('[agent-hooks] Remote Claude agent view binding cleanup deferred', error)
    return undefined
  })
  const config = raw === undefined ? null : parseClaudeAgentViewBindings(raw)
  await writeHooksJsonRemote(sftp, markerPath, retirementMarker(previous, marker, config))
  if (config && raw !== undefined) {
    const next = withoutOwnedBinding(config, marker)
    if (JSON.stringify(config) !== JSON.stringify(next)) {
      await writeHooksJsonRemote(sftp, keybindings, next, {
        serialized: serializeClaudeAgentViewBindings(raw, next)
      })
    }
  }
  if (legacy?.owner === ownership.owner) {
    await renamePlain(sftp, root, posix.join(configDir, `mio-agent-view-retired-${randomUUID()}`))
  }
}
