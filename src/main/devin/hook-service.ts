import type { ParseError } from 'jsonc-parser'
import { hooksJsonErrorStatus } from '../agent-hooks/installation/configuration/hooks-json-read'
import type { SFTPWrapper } from 'ssh2'
import type { AgentHookInstallStatus } from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { getManagedHooksStatus } from '../agent-hooks/installation/configuration/managed-hooks-status'
import { buildWindowsAgentHookPostCommand } from '../agent-hooks/installation/commands/windows-agent-hook-post-command'
import { buildStandardAgentHookScript } from '../agent-hooks/installation/scripts/standard-agent-hook-script'
import { buildPosixFormAgentHookPostCommand } from '../agent-hooks/installation/scripts/hook-post-command'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import { readTextFileRemote } from '../agent-hooks/installation/remote/hook-text-files-remote'
import { writeHooksJsonRemote } from '../agent-hooks/installation/configuration/hooks-json-remote'
import { writeManagedScriptRemote } from '../agent-hooks/installation/scripts/managed-script-write-remote'
import {
  applyDevinManagedHooks,
  DEVIN_EVENTS,
  getDevinConfigPath,
  getDevinManagedCommand,
  getDevinManagedScriptFileName,
  getDevinManagedScriptPath,
  getDevinPosixManagedScriptFileName,
  getDevinRemoteConfigPath,
  getDevinRemoteManagedCommand,
  removeDevinManagedHooks
} from './hook-settings'
import {
  mergeHookInstallDetail,
  parseDevinHooksConfigText,
  readConfigFromMioOverlapDetail,
  readDevinHooksConfig,
  readDevinHooksSource,
  serializeDevinHooksConfig
} from './hook-config-json'

function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  return buildStandardAgentHookScript('devin', target, {
    windowsPostCommand: buildWindowsAgentHookPostCommand,
    posixPostCommand: buildPosixFormAgentHookPostCommand
  })
}

function configError(configPath: string, errors: ParseError[]): AgentHookInstallStatus {
  return hooksJsonErrorStatus(
    'devin',
    configPath,
    'Could not parse Devin config.json',
    errors.length > 0
  )
}

export class DevinHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getDevinManagedScriptPath(), getManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getDevinConfigPath()
    const scriptPath = getDevinManagedScriptPath()
    const errors: ParseError[] = []
    const config = await readDevinHooksConfig(configPath, errors)
    if (!config) {
      return configError(configPath, errors)
    }

    const status = getManagedHooksStatus(
      'devin',
      config,
      configPath,
      getDevinManagedCommand(scriptPath),
      DEVIN_EVENTS
    )
    return {
      ...status,
      detail: mergeHookInstallDetail(status.detail, readConfigFromMioOverlapDetail(config))
    }
  }

  async install(): Promise<AgentHookInstallStatus> {
    const configPath = getDevinConfigPath()
    const scriptPath = getDevinManagedScriptPath()
    const errors: ParseError[] = []
    const source = await readDevinHooksSource(configPath, errors)
    if (!source) {
      return configError(configPath, errors)
    }

    const command = getDevinManagedCommand(scriptPath)
    const nextConfig = applyDevinManagedHooks(
      source.config,
      command,
      getDevinManagedScriptFileName()
    )
    await restoreManagedScript(scriptPath, getManagedScript())
    await writeHooksJsonAsync(configPath, nextConfig, {
      serialized: serializeDevinHooksConfig(source.text, nextConfig)
    })
    return this.getStatus()
  }

  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    // Remote hook scripts use POSIX syntax regardless of the local platform.
    const remoteConfigPath = getDevinRemoteConfigPath(remoteHome)
    const remoteScriptFileName = getDevinPosixManagedScriptFileName()
    const remoteScriptPath = `${remoteHome.replace(/\/$/, '')}/.mio/agent-hooks/${remoteScriptFileName}`
    try {
      const body = await readTextFileRemote(sftp, remoteConfigPath)
      const config =
        body === null ? {} : parseDevinHooksConfigText(body, 'remote Devin config.json')
      if (!config) {
        return {
          agent: 'devin',
          state: 'error',
          configPath: remoteConfigPath,
          managedHooksPresent: false,
          detail: 'Could not parse remote Devin config.json'
        }
      }

      const command = getDevinRemoteManagedCommand(remoteScriptPath)
      const nextConfig = applyDevinManagedHooks(config, command, remoteScriptFileName)

      // Publish the script before its config so partial installs cannot reference a missing script.
      await writeManagedScriptRemote(sftp, remoteScriptPath, getManagedScript('posix'))
      await writeHooksJsonRemote(sftp, remoteConfigPath, nextConfig, {
        serialized: serializeDevinHooksConfig(body, nextConfig)
      })

      return {
        agent: 'devin',
        state: 'installed',
        configPath: remoteConfigPath,
        managedHooksPresent: true,
        detail: null
      }
    } catch (err) {
      return {
        agent: 'devin',
        state: 'error',
        configPath: remoteConfigPath,
        managedHooksPresent: false,
        detail: err instanceof Error ? err.message : String(err)
      }
    }
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getDevinConfigPath()
    const errors: ParseError[] = []
    const source = await readDevinHooksSource(configPath, errors)
    if (!source) {
      return configError(configPath, errors)
    }
    const { config: nextConfig, changed } = removeDevinManagedHooks(
      source.config,
      getDevinManagedScriptFileName()
    )
    if (changed) {
      await writeHooksJsonAsync(configPath, nextConfig, {
        serialized: serializeDevinHooksConfig(source.text, nextConfig)
      })
    }
    return this.getStatus()
  }
}

export const devinHookService = new DevinHookService()
