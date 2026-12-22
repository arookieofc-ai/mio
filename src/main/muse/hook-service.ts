import { readFile, unlink } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import type { ParseError } from 'jsonc-parser'
import type { SFTPWrapper } from 'ssh2'

// Muse allowlists hook environment variables; persist Mio coordinates to preserve attribution.
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { buildStandardAgentHookScript } from '../agent-hooks/installation/scripts/standard-agent-hook-script'
import { hooksJsonErrorStatus } from '../agent-hooks/installation/configuration/hooks-json-read'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import {
  readTextFileRemote,
  writeTextFileRemoteAtomic
} from '../agent-hooks/installation/remote/hook-text-files-remote'
import { writeManagedScriptRemote } from '../agent-hooks/installation/scripts/managed-script-write-remote'
import {
  buildMuseManagedHooksFile,
  getMuseConfigPath,
  getMuseManagedCommand,
  getMuseManagedCommandMatcher,
  getMuseManagedHooksPath,
  getMuseManagedScriptPath,
  getMuseRemoteConfigPath,
  getMuseRemoteManagedCommand,
  getMuseRemoteManagedHooksPath,
  MUSE_HOOK_EVENTS,
  readManagedMuseHookEvents,
  refreshMuseManagedHooksFile
} from './hook-settings'
import {
  hasMioEnvVars,
  MUSE_MANAGED_HOOK_ENV_VARS,
  parseMuseSettingsText,
  readMuseSettingsSource,
  serializeMuseSettings
} from './hook-config-json'

function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  return buildStandardAgentHookScript('muse', target)
}

async function readManagedHooksFile(managedHooksPath: string): Promise<string | null> {
  try {
    return await readFile(managedHooksPath, 'utf-8')
  } catch (error) {
    return isDefinitiveAbsence(error) ? '' : null
  }
}

function settingsError(configPath: string, errors: ParseError[]): AgentHookInstallStatus {
  return hooksJsonErrorStatus(
    'muse',
    configPath,
    'Could not read Muse settings.json',
    errors.length > 0
  )
}

function buildStatus(
  config: Record<string, unknown>,
  pointer: string | undefined,
  managedHooksPath: string,
  managedText: string | null,
  configPath: string
): AgentHookInstallStatus {
  const base = { agent: 'muse' as const, configPath }
  if (managedText === null) {
    return {
      ...base,
      state: 'error',
      managedHooksPresent: false,
      detail: 'Could not read Mio managed hooks file'
    }
  }
  if (pointer !== managedHooksPath) {
    return {
      ...base,
      state: 'not_installed',
      managedHooksPresent: false,
      detail:
        pointer === undefined
          ? null
          : `managed_hooks_path points at ${pointer}, not the Mio managed hooks file`
    }
  }
  const parsed = parseMuseSettingsText(managedText, 'Mio managed Muse hooks')
  const present = readManagedMuseHookEvents(parsed, getMuseManagedCommandMatcher())
  const missing = MUSE_HOOK_EVENTS.filter((event) => !present.has(event))
  const configuredEnv = Array.isArray(config.managed_hooks_env_vars)
    ? config.managed_hooks_env_vars.filter((value): value is string => typeof value === 'string')
    : []
  const missingEnv = MUSE_MANAGED_HOOK_ENV_VARS.filter((name) => !configuredEnv.includes(name))
  let state: AgentHookInstallState
  let detail: string | null
  if (missing.length === 0 && missingEnv.length === 0) {
    state = 'installed'
    detail = null
  } else if (present.size === 0) {
    state = 'not_installed'
    detail = null
  } else {
    state = 'partial'
    detail = [
      missing.length > 0 ? `events: ${missing.join(', ')}` : null,
      missingEnv.length > 0 ? `environment variables: ${missingEnv.join(', ')}` : null
    ]
      .filter(Boolean)
      .join('; ')
  }
  return { ...base, state, managedHooksPresent: present.size > 0, detail }
}

export class MuseHookService {
  async refreshManagedScripts(): Promise<void> {
    const present = await refreshManagedScriptIfPresent(
      getMuseManagedScriptPath(),
      getManagedScript()
    )
    if (present && process.platform === 'win32') {
      await refreshMuseManagedHooksFile()
    }
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getMuseConfigPath()
    const managedHooksPath = getMuseManagedHooksPath()
    const errors: ParseError[] = []
    const source = await readMuseSettingsSource(configPath, errors)
    if (!source) {
      return settingsError(configPath, errors)
    }
    const pointer =
      typeof source.config.managed_hooks_path === 'string'
        ? source.config.managed_hooks_path
        : undefined
    return buildStatus(
      source.config,
      pointer,
      managedHooksPath,
      await readManagedHooksFile(managedHooksPath),
      configPath
    )
  }

  async install(): Promise<AgentHookInstallStatus> {
    const configPath = getMuseConfigPath()
    const managedHooksPath = getMuseManagedHooksPath()
    const errors: ParseError[] = []
    const source = await readMuseSettingsSource(configPath, errors)
    if (!source) {
      return settingsError(configPath, errors)
    }
    const existingPointer =
      typeof source.config.managed_hooks_path === 'string'
        ? source.config.managed_hooks_path
        : undefined
    if (existingPointer !== undefined && existingPointer !== managedHooksPath) {
      return {
        agent: 'muse',
        state: 'not_installed',
        configPath,
        managedHooksPresent: false,
        detail: `managed_hooks_path points at ${existingPointer}; leaving the user's managed hooks untouched`
      }
    }
    const scriptPath = getMuseManagedScriptPath()
    const command = getMuseManagedCommand(scriptPath)
    // Publish script/hooks before settings can point at them.
    await restoreManagedScript(scriptPath, getManagedScript())
    await writeHooksJsonAsync(
      managedHooksPath,
      { hooks: {} },
      {
        serialized: buildMuseManagedHooksFile(command)
      }
    )
    await writeHooksJsonAsync(configPath, source.config, {
      serialized: serializeMuseSettings(source.text, managedHooksPath)
    })
    return await this.getStatus()
  }

  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const remoteConfigPath = getMuseRemoteConfigPath(remoteHome)
    const remoteScriptPath = `${remoteHome.replace(/\/$/, '')}/.mio/agent-hooks/muse-hook.sh`
    const remoteManagedHooksPath = getMuseRemoteManagedHooksPath(remoteHome)
    try {
      const body = await readTextFileRemote(sftp, remoteConfigPath)
      const config = body === null ? {} : parseMuseSettingsText(body, 'remote Muse settings.json')
      if (!config) {
        return {
          agent: 'muse',
          state: 'error',
          configPath: remoteConfigPath,
          managedHooksPresent: false,
          detail: 'Could not parse remote Muse settings.json'
        }
      }
      const existingPointer =
        typeof config.managed_hooks_path === 'string' ? config.managed_hooks_path : undefined
      if (existingPointer !== undefined && existingPointer !== remoteManagedHooksPath) {
        return {
          agent: 'muse',
          state: 'not_installed',
          configPath: remoteConfigPath,
          managedHooksPresent: false,
          detail: `managed_hooks_path points at ${existingPointer}; leaving the user's managed hooks untouched`
        }
      }
      const command = getMuseRemoteManagedCommand(remoteScriptPath)
      // Publish script/hooks before settings can point at them.
      await writeManagedScriptRemote(sftp, remoteScriptPath, getManagedScript('posix'))
      await writeTextFileRemoteAtomic(
        sftp,
        remoteManagedHooksPath,
        buildMuseManagedHooksFile(command)
      )
      await writeTextFileRemoteAtomic(
        sftp,
        remoteConfigPath,
        serializeMuseSettings(body, remoteManagedHooksPath)
      )
      return {
        agent: 'muse',
        state: 'installed',
        configPath: remoteConfigPath,
        managedHooksPresent: true,
        detail: null
      }
    } catch (err) {
      return {
        agent: 'muse',
        state: 'error',
        configPath: remoteConfigPath,
        managedHooksPresent: false,
        detail: err instanceof Error ? err.message : String(err)
      }
    }
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getMuseConfigPath()
    const managedHooksPath = getMuseManagedHooksPath()
    const errors: ParseError[] = []
    const source = await readMuseSettingsSource(configPath, errors)
    if (!source) {
      return settingsError(configPath, errors)
    }
    // Builds before the env-var cleanup dropped only the pointer; finish those too.
    const pointer = source.config.managed_hooks_path
    if (pointer === managedHooksPath || (pointer === undefined && hasMioEnvVars(source.config))) {
      await writeHooksJsonAsync(configPath, source.config, {
        serialized: serializeMuseSettings(source.text, undefined)
      })
    }
    try {
      await unlink(managedHooksPath)
    } catch {}
    return await this.getStatus()
  }
}

export const museHookService = new MuseHookService()
