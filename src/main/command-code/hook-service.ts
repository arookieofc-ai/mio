import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type { AgentHookInstallStatus } from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { getManagedHooksStatus } from '../agent-hooks/installation/configuration/managed-hooks-status'
import { buildInstalledManagedHookEvents } from '../agent-hooks/installation/configuration/managed-hooks-json-events'
import { createManagedCommandMatcher } from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import {
  readHooksJsonAsync,
  readHooksJsonWithRawAsync
} from '../agent-hooks/installation/configuration/hooks-json-read'
import { wrapPosixHookCommand } from '../agent-hooks/installation/commands/posix-hook-command'
import { withoutManagedHooks } from '../agent-hooks/installation/configuration/hooks-json-write'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import { wrapWindowsBatchHookCommand } from '../agent-hooks/installation/commands/windows-direct-cmd-hook-command'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import { installRemoteJsonHooks } from '../agent-hooks/installation/remote/remote-json-hook-install'
import { buildCommandCodeManagedScript } from './command-code-managed-script'

const COMMAND_CODE_EVENTS = [
  {
    eventName: 'PreToolUse',
    definition: { matcher: '.*', hooks: [{ type: 'command', command: '' }] }
  },
  {
    eventName: 'PostToolUse',
    definition: { matcher: '.*', hooks: [{ type: 'command', command: '' }] }
  },
  { eventName: 'Stop', definition: { hooks: [{ type: 'command', command: '' }] } }
] as const

function getConfigPath(): string {
  return join(homedir(), '.commandcode', 'settings.json')
}

function getManagedScriptFileName(): string {
  return process.platform === 'win32' ? 'command-code-hook.cmd' : 'command-code-hook.sh'
}

function getManagedScriptPath(): string {
  return getSharedManagedScriptPath(getManagedScriptFileName())
}

function getManagedCommand(scriptPath: string): string {
  return process.platform === 'win32'
    ? wrapWindowsBatchHookCommand(scriptPath)
    : getPosixManagedCommand(scriptPath)
}

function getPosixManagedCommand(scriptPath: string): string {
  return wrapPosixHookCommand(scriptPath)
}

export class CommandCodeHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getManagedScriptPath(), buildCommandCodeManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getManagedScriptPath()
    const config = await readHooksJsonAsync(configPath)
    if (!config) {
      return {
        agent: 'command-code',
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: 'Could not parse Command Code settings.json'
      }
    }

    return getManagedHooksStatus(
      'command-code',
      config,
      configPath,
      getManagedCommand(scriptPath),
      COMMAND_CODE_EVENTS
    )
  }

  async install(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getManagedScriptPath()
    const config = await readHooksJsonAsync(configPath)
    if (!config) {
      return {
        agent: 'command-code',
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: 'Could not parse Command Code settings.json'
      }
    }

    config.hooks = buildInstalledManagedHookEvents(
      config,
      COMMAND_CODE_EVENTS,
      getManagedCommand(scriptPath),
      getManagedScriptFileName()
    )
    await restoreManagedScript(scriptPath, buildCommandCodeManagedScript())
    await writeHooksJsonAsync(configPath, config)
    return this.getStatus()
  }

  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const home = remoteHome.replace(/\/$/, '')
    const remoteConfigPath = `${home}/.commandcode/settings.json`
    const remoteScriptPath = `${home}/.mio/agent-hooks/command-code-hook.sh`
    return installRemoteJsonHooks(sftp, {
      agent: 'command-code',
      configPath: remoteConfigPath,
      scriptPath: remoteScriptPath,
      parseFailure: 'Could not parse remote Command Code settings.json',
      configure: (config) => {
        config.hooks = buildInstalledManagedHookEvents(
          config,
          COMMAND_CODE_EVENTS,
          getPosixManagedCommand(remoteScriptPath),
          'command-code-hook.sh'
        )
        return config
      },
      script: () => buildCommandCodeManagedScript('posix')
    })
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const { config, raw } = await readHooksJsonWithRawAsync(configPath)
    if (!config) {
      return {
        agent: 'command-code',
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: 'Could not parse Command Code settings.json'
      }
    }

    const next = withoutManagedHooks(
      config,
      raw,
      createManagedCommandMatcher(getManagedScriptFileName())
    )
    if (next) {
      await writeHooksJsonAsync(configPath, next)
    }
    return this.getStatus()
  }
}

export const commandCodeHookService = new CommandCodeHookService()
