import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type { AgentHookInstallStatus } from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import {
  buildManagedCommandDefinition,
  type HookDefinition
} from '../agent-hooks/installation/configuration/hook-config-schema'
import {
  hookDefinitionHasManagedCommand,
  removeManagedCommands
} from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import {
  isPlainObject,
  parseHooksJsonText,
  readHooksJsonWithRawAsync
} from '../agent-hooks/installation/configuration/hooks-json-read'
import { withoutManagedHooks } from '../agent-hooks/installation/configuration/hooks-json-write'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript,
  scriptStillExists
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import { installRemoteJsonHooks } from '../agent-hooks/installation/remote/remote-json-hook-install'
import { CURSOR_EVENTS, type CursorEvent } from './hook-events'
import {
  getManagedCommand,
  getManagedScript,
  getPosixManagedCommand,
  getWindowsPromptWrapperScript,
  getWindowsPromptWrapperScriptPath,
  hasStaleManagedCursorCommand,
  isCursorManagedCommand,
  stripManagedCursorHookEntries
} from './hook-script'

function getConfigPath(): string {
  return join(homedir(), '.cursor', 'hooks.json')
}

function getManagedScriptFileName(): string {
  return process.platform === 'win32' ? 'cursor-hook.cmd' : 'cursor-hook.sh'
}

function getManagedScriptPath(): string {
  return getSharedManagedScriptPath(getManagedScriptFileName())
}

type ManagedEntryScan = { events: CursorEvent[]; outdated: boolean }

// Events whose Mio entries differ from the single entry this build writes; retired events always count.
async function scanManagedEntries(
  configPath: string,
  scriptPath: string
): Promise<ManagedEntryScan> {
  const scan: ManagedEntryScan = { events: [], outdated: false }
  // A missing or unreadable file has no Mio entries to repair.
  const raw = await readFile(configPath, 'utf8').catch(() => null)
  const hooks = raw === null ? {} : (parseHooksJsonText(raw)?.hooks ?? {})
  for (const [eventName, definitions] of Object.entries(hooks)) {
    const managed = Array.isArray(definitions)
      ? definitions.filter((definition) =>
          hookDefinitionHasManagedCommand(definition, isCursorManagedCommand)
        )
      : []
    if (managed.length === 0) {
      continue
    }
    const event = CURSOR_EVENTS.find((candidate) => candidate === eventName)
    if (!event) {
      scan.outdated = true
      continue
    }
    const current = getManagedCommand(scriptPath, event)
    if (managed.length > 1 || managed[0].command !== current) {
      scan.events.push(event)
      scan.outdated = true
    }
  }
  return scan
}

function parseErrorStatus(
  configPath: string,
  detail: string,
  unparsable = false
): AgentHookInstallStatus {
  return {
    agent: 'cursor',
    state: 'error',
    configPath,
    managedHooksPresent: false,
    detail,
    ...(unparsable ? { failureKind: 'parse' as const } : {})
  }
}

export class CursorHookService {
  async refreshManagedScripts(): Promise<void> {
    const scriptPath = getManagedScriptPath()
    if (process.platform === 'win32' && (await scriptStillExists(scriptPath))) {
      await restoreManagedScript(
        getWindowsPromptWrapperScriptPath(scriptPath),
        getWindowsPromptWrapperScript()
      )
    }
    await refreshManagedScriptIfPresent(scriptPath, getManagedScript())
    // Cursor desktop runs these entries without the CLI that gates install(); update only what Mio already owns.
    const scan = await scanManagedEntries(getConfigPath(), scriptPath)
    if (scan.outdated) {
      await this.install(scan.events, { onlyOwnedEvents: true })
    }
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getManagedScriptPath()
    const { config, unparsable } = await readHooksJsonWithRawAsync(configPath)
    if (!config) {
      return parseErrorStatus(configPath, 'Could not parse Cursor hooks.json', unparsable)
    }

    const expectedByEvent = new Map<string, string>(
      CURSOR_EVENTS.map((eventName) => [eventName, getManagedCommand(scriptPath, eventName)])
    )
    const missing: string[] = []
    let presentCount = 0
    for (const [eventName, command] of expectedByEvent) {
      const definitions = Array.isArray(config.hooks?.[eventName]) ? config.hooks![eventName]! : []
      // Accept both Cursor's direct command and legacy nested Claude-shaped definitions.
      const hasCommand = definitions.some(
        (definition) =>
          isPlainObject(definition) &&
          (definition.command === command ||
            (Array.isArray(definition.hooks) &&
              definition.hooks.some((hook) => isPlainObject(hook) && hook.command === command)))
      )
      if (hasCommand) {
        presentCount += 1
      } else {
        missing.push(eventName)
      }
    }
    const staleManagedPresent = hasStaleManagedCursorCommand(config.hooks ?? {}, expectedByEvent)
    const managedHooksPresent = presentCount > 0 || staleManagedPresent
    if (missing.length === 0 && !staleManagedPresent) {
      return { agent: 'cursor', state: 'installed', configPath, managedHooksPresent, detail: null }
    }
    if (!managedHooksPresent) {
      return {
        agent: 'cursor',
        state: 'not_installed',
        configPath,
        managedHooksPresent,
        detail: null
      }
    }
    const detail =
      missing.length > 0
        ? `Managed hook missing for events: ${missing.join(', ')}`
        : 'Stale managed hook entries need cleanup'
    return { agent: 'cursor', state: 'partial', configPath, managedHooksPresent, detail }
  }

  async install(
    events: readonly CursorEvent[] = CURSOR_EVENTS,
    options: { onlyOwnedEvents?: boolean } = {}
  ): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getManagedScriptPath()
    const { config, unparsable } = await readHooksJsonWithRawAsync(configPath)
    if (!config) {
      return parseErrorStatus(configPath, 'Could not parse Cursor hooks.json', unparsable)
    }

    const nextHooks = { ...config.hooks }
    const managedEvents = new Set<string>(CURSOR_EVENTS)
    // Remove managed hooks from retired events so upgrades stop invoking them.
    const strippedRetired = stripManagedCursorHookEntries(nextHooks, managedEvents)
    let wroteEvent = false

    for (const eventName of events) {
      const command = getManagedCommand(scriptPath, eventName)
      const current = Array.isArray(nextHooks[eventName]) ? nextHooks[eventName] : []
      // The refresh scan read the file earlier; skip events the user has since cleared of Mio entries.
      if (
        options.onlyOwnedEvents &&
        !current.some((definition) =>
          hookDefinitionHasManagedCommand(definition, isCursorManagedCommand)
        )
      ) {
        continue
      }
      const cleaned = removeManagedCommands(current, isCursorManagedCommand)
      // Cursor requires command directly on the definition.
      const definition: HookDefinition = buildManagedCommandDefinition(command)
      nextHooks[eventName] = [...cleaned, definition]
      wroteEvent = true
    }

    if (options.onlyOwnedEvents && !wroteEvent && !strippedRetired) {
      return this.getStatus()
    }

    // Cursor requires version 1; preserve user-pinned versions.
    const nextConfig: Record<string, unknown> = { ...config, hooks: nextHooks }
    if (nextConfig.version === undefined) {
      nextConfig.version = 1
    }
    if (!options.onlyOwnedEvents || wroteEvent) {
      const scripts: [string, string][] = [[scriptPath, getManagedScript()]]
      if (process.platform === 'win32') {
        scripts.push([
          getWindowsPromptWrapperScriptPath(scriptPath),
          getWindowsPromptWrapperScript()
        ])
      }
      for (const [path, content] of scripts) {
        await restoreManagedScript(path, content)
      }
    }
    await writeHooksJsonAsync(configPath, nextConfig)
    return this.getStatus()
  }

  // Remote installs must match local hook behavior while using POSIX paths.
  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const remoteConfigPath = `${remoteHome.replace(/\/$/, '')}/.cursor/hooks.json`
    const remoteScriptPath = `${remoteHome.replace(/\/$/, '')}/.mio/agent-hooks/cursor-hook.sh`
    return installRemoteJsonHooks(sftp, {
      agent: 'cursor',
      configPath: remoteConfigPath,
      scriptPath: remoteScriptPath,
      parseFailure: 'Could not parse remote Cursor hooks.json',
      configure: (config) => {
        const nextHooks = { ...config.hooks }

        for (const eventName of CURSOR_EVENTS) {
          const command = getPosixManagedCommand(remoteScriptPath, eventName)
          const current = Array.isArray(nextHooks[eventName]) ? nextHooks[eventName] : []
          const cleaned = removeManagedCommands(current, isCursorManagedCommand)
          const definition: HookDefinition = buildManagedCommandDefinition(command)
          nextHooks[eventName] = [...cleaned, definition]
        }

        const nextConfig: Record<string, unknown> = { ...config, hooks: nextHooks }
        if (nextConfig.version === undefined) {
          nextConfig.version = 1
        }
        return nextConfig
      },
      script: () => getManagedScript('posix')
    })
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const { config, raw, unparsable } = await readHooksJsonWithRawAsync(configPath)
    if (!config) {
      return parseErrorStatus(configPath, 'Could not parse Cursor hooks.json', unparsable)
    }

    const next = withoutManagedHooks(config, raw, isCursorManagedCommand)
    if (next) {
      await writeHooksJsonAsync(configPath, next)
    }
    return this.getStatus()
  }
}

export const cursorHookService = new CursorHookService()
