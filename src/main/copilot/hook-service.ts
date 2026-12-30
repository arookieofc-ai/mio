import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import {
  createManagedCommandMatcher,
  removeManagedHooksFromConfig
} from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { buildInstalledManagedHookEvents } from '../agent-hooks/installation/configuration/managed-hooks-json-events'
import {
  hooksJsonErrorStatus,
  readHooksJsonWithRawAsync
} from '../agent-hooks/installation/configuration/hooks-json-read'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'

import {
  COPILOT_CONFIG_KEYS,
  COPILOT_EVENT_BY_CONFIG_KEY,
  COPILOT_HOOKS,
  definitionHasCurrentCommand,
  definitionHasStaleManagedCommand,
  getManagedCommand,
  getManagedHookDefinition
} from './copilot-managed-hook-definitions'
import {
  getManagedScript,
  getManagedScriptFileName,
  getManagedScriptPath
} from './copilot-managed-script'
import { installCopilotHooksRemote } from './copilot-remote-hook-install'

function getCopilotHome(): string {
  const fromEnv = process.env.COPILOT_HOME?.trim()
  return fromEnv ? fromEnv : join(homedir(), '.copilot')
}

function getConfigPath(): string {
  return join(getCopilotHome(), 'hooks', 'mio.json')
}

const PARSE_ERROR_DETAIL = 'Could not parse Copilot hooks/mio.json'

export class CopilotHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getManagedScriptPath(), getManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getManagedScriptPath()
    const { config, unparsable } = await readHooksJsonWithRawAsync(configPath)
    if (!config) {
      return hooksJsonErrorStatus('copilot', configPath, PARSE_ERROR_DETAIL, unparsable)
    }

    const isManagedCommand = createManagedCommandMatcher(getManagedScriptFileName())
    const missing: string[] = []
    let presentCount = 0
    let staleManagedPresent = false
    const commandByConfigKey = new Map<string, string>()
    for (const { configKey, eventName } of COPILOT_HOOKS) {
      const command = getManagedCommand(scriptPath, eventName)
      commandByConfigKey.set(configKey, command)
      const definitions = Array.isArray(config.hooks?.[configKey]) ? config.hooks![configKey]! : []
      const hasCurrentCommand = definitions.some((definition) =>
        definitionHasCurrentCommand(definition, command)
      )
      if (hasCurrentCommand) {
        presentCount += 1
      } else {
        missing.push(configKey)
      }
    }
    for (const [configKey, definitions] of Object.entries(config.hooks ?? {})) {
      if (!Array.isArray(definitions)) {
        continue
      }
      const currentCommand = commandByConfigKey.get(configKey) ?? null
      staleManagedPresent =
        staleManagedPresent ||
        definitions.some((definition) =>
          definitionHasStaleManagedCommand(definition, currentCommand, isManagedCommand)
        )
    }

    const managedHooksPresent = presentCount > 0 || staleManagedPresent
    let state: AgentHookInstallState
    let detail: string | null
    if (config.disableAllHooks === true && managedHooksPresent) {
      state = 'partial'
      detail = 'Managed Copilot hook file is disabled'
    } else if (staleManagedPresent) {
      state = 'partial'
      detail = 'Managed Copilot hook file contains stale entries'
    } else if (missing.length === 0) {
      state = 'installed'
      detail = null
    } else if (presentCount === 0 && !staleManagedPresent) {
      state = 'not_installed'
      detail = null
    } else {
      state = 'partial'
      detail = `Managed hook missing for events: ${missing.join(', ')}`
    }
    return { agent: 'copilot', state, configPath, managedHooksPresent, detail }
  }

  async install(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getManagedScriptPath()
    const { config, unparsable } = await readHooksJsonWithRawAsync(configPath)
    if (!config) {
      return hooksJsonErrorStatus('copilot', configPath, PARSE_ERROR_DETAIL, unparsable)
    }

    const nextHooks = buildInstalledManagedHookEvents(
      config,
      COPILOT_CONFIG_KEYS,
      (configKey) => getManagedCommand(scriptPath, COPILOT_EVENT_BY_CONFIG_KEY[configKey]),
      getManagedScriptFileName(),
      (command) => getManagedHookDefinition(command)
    )

    config.version = 1
    delete config.disableAllHooks
    config.hooks = nextHooks
    await restoreManagedScript(scriptPath, getManagedScript())
    await writeHooksJsonAsync(configPath, config)
    return this.getStatus()
  }

  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    return installCopilotHooksRemote(sftp, remoteHome)
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const exists = await access(configPath).then(
      () => true,
      () => false
    )
    if (!exists) {
      return this.getStatus()
    }
    const { config, unparsable } = await readHooksJsonWithRawAsync(configPath)
    if (!config) {
      return hooksJsonErrorStatus('copilot', configPath, PARSE_ERROR_DETAIL, unparsable)
    }

    const { config: cleaned, changed } = removeManagedHooksFromConfig(
      config,
      getManagedScriptFileName()
    )
    if (!changed) {
      return this.getStatus()
    }
    config.hooks = cleaned.hooks
    await writeHooksJsonAsync(configPath, config)
    return this.getStatus()
  }
}

export const copilotHookService = new CopilotHookService()
