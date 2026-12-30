import type { ParseError } from 'jsonc-parser'
import { hooksJsonErrorStatus } from '../agent-hooks/installation/configuration/hooks-json-read'
import { basename } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type { AgentHookInstallStatus } from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { errorMessage } from '../../shared/errors/error-message'
import { buildStandardAgentHookScript } from '../agent-hooks/installation/scripts/standard-agent-hook-script'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import { readTextFileRemote } from '../agent-hooks/installation/remote/hook-text-files-remote'
import { writeHooksJsonRemote } from '../agent-hooks/installation/configuration/hooks-json-remote'
import { writeManagedScriptRemote } from '../agent-hooks/installation/scripts/managed-script-write-remote'
import {
  applyZCodeManagedHooks,
  getZCodeAppCliSettingsPath,
  getZCodeConfigPath,
  getZCodeManagedCommand,
  getZCodeManagedScriptFileName,
  getZCodeManagedScriptPath,
  getZCodePosixManagedScriptFileName,
  getZCodeRemoteAppCliSettingsPath,
  getZCodeRemoteConfigPath,
  getZCodeRemoteManagedCommand,
  isZCodeHooksEnabled,
  readManagedZCodeHookEvents,
  removeZCodeManagedHooks,
  ZCODE_HOOK_EVENTS,
  type ZCodeConfig
} from './hook-settings'
import {
  readZCodeConfigSource,
  serializeZCodeConfig,
  toZCodeConfigSource,
  type ZCodeConfigSource
} from './hook-config-json'

function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  return buildStandardAgentHookScript('zcode', target)
}

function zcodeHookError(configPath: string, detail: string): AgentHookInstallStatus {
  return { agent: 'zcode', state: 'error', configPath, managedHooksPresent: false, detail }
}

function buildStatus(
  config: ZCodeConfig,
  configPath: string,
  scriptFileName: string
): AgentHookInstallStatus {
  const base = { agent: 'zcode' as const, configPath }
  const present = readManagedZCodeHookEvents(config, scriptFileName)
  const missing = ZCODE_HOOK_EVENTS.filter((event) => !present.has(event))
  // ZCode defaults hooks off; require enabled as well as registered events.
  const hooksEnabled = isZCodeHooksEnabled(config)

  if (missing.length === 0 && hooksEnabled) {
    return { ...base, state: 'installed', managedHooksPresent: true, detail: null }
  }
  if (present.size === 0) {
    return { ...base, state: 'not_installed', managedHooksPresent: false, detail: null }
  }
  const reasons = [
    missing.length > 0 ? `events: ${missing.join(', ')}` : '',
    hooksEnabled ? '' : '`hooks.enabled` is false, so ZCode runs no hooks'
  ].filter(Boolean)
  return { ...base, state: 'partial', managedHooksPresent: true, detail: reasons.join('; ') }
}

/** Null source means the file exists but could not be read or parsed. */
type ZCodeHookFile = {
  path: string
  source: ZCodeConfigSource | null
  readError?: string
  unparsable?: boolean
}

// zcode-app-cli creates setting.json on first launch and migrates config.json into it; a stub would pre-empt that.
function withExistingSettingsFile(config: ZCodeHookFile, settings: ZCodeHookFile): ZCodeHookFile[] {
  return settings.source?.text === null || settings.path === config.path
    ? [config]
    : [config, settings]
}

async function readLocalHookFiles(): Promise<ZCodeHookFile[]> {
  const read = async (path: string): Promise<ZCodeHookFile> => {
    const errors: ParseError[] = []
    const source = await readZCodeConfigSource(path, errors)
    return { path, source, unparsable: errors.length > 0 }
  }
  const [config, settings] = await Promise.all([
    read(getZCodeConfigPath()),
    read(getZCodeAppCliSettingsPath())
  ])
  return withExistingSettingsFile(config, settings)
}

function readHookFileStatus(
  { path, source, unparsable }: ZCodeHookFile,
  scriptFileName: string
): AgentHookInstallStatus {
  return source
    ? buildStatus(source.config, path, scriptFileName)
    : hooksJsonErrorStatus('zcode', path, `Could not read ZCode ${basename(path)}`, unparsable)
}

// Upstream ZCode and zcode-app-cli each read only their own file, so both must carry the hooks.
function combineHookFilePair(
  config: AgentHookInstallStatus,
  settings: AgentHookInstallStatus
): AgentHookInstallStatus {
  // Either file carrying hooks must keep uninstall cleanup in play, even if the other is broken.
  const managedHooksPresent = config.managedHooksPresent || settings.managedHooksPresent
  if (config.state === 'error' || config.state === settings.state) {
    return { ...config, managedHooksPresent }
  }
  if (settings.state === 'error') {
    return { ...settings, managedHooksPresent }
  }
  const incomplete =
    config.state === 'partial' || settings.state === 'installed' ? config : settings
  return {
    ...incomplete,
    state: 'partial',
    managedHooksPresent: true,
    detail: incomplete.detail ?? 'Mio hooks are missing from this file'
  }
}

// Lists every file Mio edits so status and the uninstall plan disclose setting.json too.
function combineHookFileStatuses(statuses: AgentHookInstallStatus[]): AgentHookInstallStatus {
  const combined = statuses.reduce(combineHookFilePair)
  const additionalConfigPaths = statuses
    .map((status) => status.configPath)
    .filter((path) => path !== combined.configPath)
  return additionalConfigPaths.length > 0 ? { ...combined, additionalConfigPaths } : combined
}

export class ZCodeHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getZCodeManagedScriptPath(), getManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const scriptFileName = getZCodeManagedScriptFileName()
    return combineHookFileStatuses(
      (await readLocalHookFiles()).map((file) => readHookFileStatus(file, scriptFileName))
    )
  }

  async install(): Promise<AgentHookInstallStatus> {
    const scriptPath = getZCodeManagedScriptPath()
    const scriptFileName = getZCodeManagedScriptFileName()
    const command = getZCodeManagedCommand(scriptPath)
    const files = await readLocalHookFiles()
    // Write script before publishing config references so no event points at a missing file.
    if (files.some((file) => file.source)) {
      await restoreManagedScript(scriptPath, getManagedScript())
    }
    for (const { path, source } of files) {
      if (!source) {
        continue
      }
      const nextConfig = applyZCodeManagedHooks(source.config, command, scriptFileName)
      await writeHooksJsonAsync(path, nextConfig, {
        serialized: serializeZCodeConfig(source.text, nextConfig)
      })
    }
    return this.getStatus()
  }

  // SSH hook installation uses the remote POSIX contract.
  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const remoteConfigPath = getZCodeRemoteConfigPath(remoteHome)
    // Remote Windows is unsupported here; local process.platform cannot describe an SSH host.
    const remoteScriptFileName = getZCodePosixManagedScriptFileName()
    const remoteScriptPath = `${remoteHome.replace(/\/$/, '')}/.mio/agent-hooks/${remoteScriptFileName}`
    // Per-file so an unreadable setting.json still lets config.json install, matching local install().
    const readRemote = async (path: string): Promise<ZCodeHookFile> => {
      try {
        const text = await readTextFileRemote(sftp, path)
        return { path, source: toZCodeConfigSource(text, `remote ZCode ${basename(path)}`) }
      } catch (err) {
        return { path, source: null, readError: errorMessage(err) }
      }
    }
    try {
      const [config, settings] = await Promise.all([
        readRemote(remoteConfigPath),
        readRemote(getZCodeRemoteAppCliSettingsPath(remoteHome))
      ])
      const files = withExistingSettingsFile(config, settings)
      const command = getZCodeRemoteManagedCommand(remoteScriptPath)
      if (files.some((file) => file.source)) {
        await writeManagedScriptRemote(sftp, remoteScriptPath, getManagedScript('posix'))
      }
      const statuses: AgentHookInstallStatus[] = []
      for (const { path, source, readError } of files) {
        if (!source) {
          statuses.push(
            zcodeHookError(path, readError ?? `Could not parse remote ZCode ${basename(path)}`)
          )
          continue
        }
        const nextConfig = applyZCodeManagedHooks(source.config, command, remoteScriptFileName)
        await writeHooksJsonRemote(sftp, path, nextConfig, {
          serialized: serializeZCodeConfig(source.text, nextConfig)
        })
        statuses.push(buildStatus(nextConfig, path, remoteScriptFileName))
      }
      return combineHookFileStatuses(statuses)
    } catch (err) {
      return zcodeHookError(remoteConfigPath, errorMessage(err))
    }
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const scriptFileName = getZCodeManagedScriptFileName()
    for (const { path, source } of await readLocalHookFiles()) {
      if (!source) {
        continue
      }
      const { config: nextConfig, changed } = removeZCodeManagedHooks(source.config, scriptFileName)
      if (changed) {
        await writeHooksJsonAsync(path, nextConfig, {
          serialized: serializeZCodeConfig(source.text, nextConfig)
        })
      }
    }
    return this.getStatus()
  }
}

export const zcodeHookService = new ZCodeHookService()
