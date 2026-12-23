import { join } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { buildWindowsAgentHookPostCommand } from '../agent-hooks/installation/commands/windows-agent-hook-post-command'
import { buildStandardAgentHookScript } from '../agent-hooks/installation/scripts/standard-agent-hook-script'
import { buildPosixFormAgentHookPostCommand } from '../agent-hooks/installation/scripts/hook-post-command'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import {
  isPlainObject,
  hooksJsonErrorStatus,
  readHooksJsonWithRawAsync
} from '../agent-hooks/installation/configuration/hooks-json-read'
import { isCrashBlankedFileContent } from '../../shared/file-content/blank-file-content'
import { wrapPosixHookCommand } from '../agent-hooks/installation/commands/posix-hook-command'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import { wrapLocalHookCommand as getManagedCommand } from '../agent-hooks/installation/commands/local-hook-command'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import {
  readHooksJsonRemoteWithRaw,
  writeHooksJsonRemote
} from '../agent-hooks/installation/configuration/hooks-json-remote'
import { writeManagedScriptRemote } from '../agent-hooks/installation/scripts/managed-script-write-remote'
import { readManagedHookEventsFromJson } from '../agent-hooks/installation/configuration/managed-hooks-json-events'
import {
  DROID_EVENTS,
  hasManagedDroidHooks,
  readDroidHooksFile,
  readDroidHooksFileRemote,
  nextDroidHookEvents,
  type DroidHookEvents,
  type DroidHooksFile
} from './droid-hook-config-files'
import { droidFactoryDir } from './droid-factory-dir'

function getManagedScriptFileName(): string {
  return process.platform === 'win32' ? 'droid-hook.cmd' : 'droid-hook.sh'
}

function getManagedScriptPath(): string {
  return getSharedManagedScriptPath(getManagedScriptFileName())
}

function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  return buildStandardAgentHookScript('droid', target, {
    windowsPostCommand: buildWindowsAgentHookPostCommand,
    posixPostCommand: buildPosixFormAgentHookPostCommand
  })
}

function droidHookError(configPath: string, detail: string): AgentHookInstallStatus {
  return { agent: 'droid', state: 'error', configPath, managedHooksPresent: false, detail }
}

type DroidConfigFiles = {
  hooksFile: DroidHooksFile
  settingsPath: string
  settings: Record<string, unknown>
  /** settings.json bytes as read; null when absent. A NUL-filled file rebuilt from its .bak must be
   * written even when the hooks are unchanged. */
  settingsRaw: string | null
}

async function readDroidConfigFiles(): Promise<DroidConfigFiles | AgentHookInstallStatus> {
  const settingsPath = join(droidFactoryDir(), 'settings.json')
  const {
    raw: settingsRaw,
    config: settings,
    unparsable
  } = await readHooksJsonWithRawAsync(settingsPath)
  const hooksFile = await readDroidHooksFile(droidFactoryDir())
  if (!settings) {
    const detail = 'Could not parse Factory settings.json'
    const managedHooksPresent =
      !isCrashBlankedFileContent(hooksFile.raw) &&
      hasManagedDroidHooks(hooksFile.events, getManagedScriptFileName())
    return {
      ...hooksJsonErrorStatus('droid', settingsPath, detail, unparsable),
      managedHooksPresent,
      ...(managedHooksPresent ? { additionalConfigPaths: [hooksFile.path] } : {})
    }
  }
  return { hooksFile, settingsPath, settings, settingsRaw }
}

type DroidConfigUpdate = {
  /** Null maps mean the file must be left untouched on disk. */
  hooks: DroidHookEvents | null
  settingsHooks: DroidHookEvents | null
  /** The config as it reads after the update is written. */
  next: DroidConfigFiles
}

function nextDroidConfigFiles(
  files: DroidConfigFiles,
  scriptFileName: string,
  command: string | null
): DroidConfigUpdate {
  const { hooksFile, settings } = files
  const hooks = hooksFile.editable
    ? nextDroidHookEvents(hooksFile.events, scriptFileName, command, 'hooks')
    : null
  const settingsHooks = nextDroidHookEvents(settings.hooks, scriptFileName, command, 'settings')
  return {
    hooks,
    settingsHooks,
    next: {
      ...files,
      hooksFile: { ...hooksFile, events: hooks ?? hooksFile.events },
      settings: { ...settings, hooks: settingsHooks ?? settings.hooks }
    }
  }
}

async function writeDroidConfigFiles(
  files: DroidConfigFiles,
  command: string | null
): Promise<DroidConfigFiles> {
  const { hooks, settingsHooks, next } = nextDroidConfigFiles(
    files,
    getManagedScriptFileName(),
    command
  )
  // A crash-blanked file was rebuilt from its .bak, so it differs from the disk even when nothing changed.
  if (hooks || (files.hooksFile.editable && isCrashBlankedFileContent(files.hooksFile.raw))) {
    await writeHooksJsonAsync(files.hooksFile.path, next.hooksFile.events)
  }
  if (settingsHooks || isCrashBlankedFileContent(files.settingsRaw)) {
    await writeHooksJsonAsync(files.settingsPath, next.settings)
  }
  return next
}

// Names the hooks file when it hides an event Mio cannot add itself to.
function describeUneditableHooksFile(hooksFile: DroidHooksFile, missing: string[]): string | null {
  return !hooksFile.editable &&
    missing.some((eventName) => Object.hasOwn(hooksFile.events, eventName))
    ? `${hooksFile.path} has comments; Mio cannot edit it`
    : null
}

function buildStatus(
  { hooksFile, settingsPath, settings }: DroidConfigFiles,
  command: string,
  scriptFileName: string
): AgentHookInstallStatus {
  // Droid's merge: each hooks-file key replaces the same settings.json key.
  const effective: DroidHookEvents = {
    ...(isPlainObject(settings.hooks) ? settings.hooks : {}),
    ...hooksFile.events
  }
  const eventNames = DROID_EVENTS.map((event) => event.eventName)
  const present = readManagedHookEventsFromJson(
    { hooks: effective },
    eventNames,
    (hookCommand) => hookCommand === command
  )
  const missing = eventNames.filter((eventName) => !present.has(eventName))
  const presentCount = DROID_EVENTS.length - missing.length
  const hooksFileHasManagedHooks = hasManagedDroidHooks(hooksFile.events, scriptFileName)
  const settingsHasManagedHooks = hasManagedDroidHooks(settings.hooks, scriptFileName)
  // Droid reads hooks.hooksDisabled; the top-level key is a fallback for older Factory settings.
  const hooksDisabled = (effective.hooksDisabled ?? settings.hooksDisabled) === true
  let state: AgentHookInstallState
  let detail: string | null
  // Report hooksDisabled even for partial installs so reinstalling cannot appear to fix it.
  if (missing.length === 0 || presentCount === 0) {
    state = hooksDisabled ? 'partial' : missing.length === 0 ? 'installed' : 'not_installed'
    detail = hooksDisabled ? 'Droid hooks are disabled in Factory settings' : null
  } else {
    state = 'partial'
    detail = hooksDisabled
      ? `Droid hooks are disabled in Factory settings; managed hook missing for events: ${missing.join(', ')}`
      : `Managed hook missing for events: ${missing.join(', ')}`
  }
  const hooksFileProblem = describeUneditableHooksFile(hooksFile, missing)
  if (hooksFileProblem) {
    detail = detail ? `${detail}; ${hooksFileProblem}` : hooksFileProblem
  }
  return {
    agent: 'droid',
    state,
    configPath: settingsPath,
    ...(hooksFileHasManagedHooks ? { additionalConfigPaths: [hooksFile.path] } : {}),
    managedHooksPresent: settingsHasManagedHooks || hooksFileHasManagedHooks,
    detail
  }
}

function buildLocalStatus(files: DroidConfigFiles): AgentHookInstallStatus {
  return buildStatus(files, getManagedCommand(getManagedScriptPath()), getManagedScriptFileName())
}

export class DroidHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getManagedScriptPath(), getManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const files = await readDroidConfigFiles()
    return 'agent' in files ? files : buildLocalStatus(files)
  }

  async install(): Promise<AgentHookInstallStatus> {
    const files = await readDroidConfigFiles()
    if ('agent' in files) {
      return files
    }
    const scriptPath = getManagedScriptPath()
    await restoreManagedScript(scriptPath, getManagedScript())
    return buildLocalStatus(await writeDroidConfigFiles(files, getManagedCommand(scriptPath)))
  }

  // Remote installs always use POSIX scripts and paths, including from Windows clients.
  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const home = remoteHome.replace(/\/$/, '')
    const remoteFactoryDir = `${home}/.factory`
    const remoteSettingsPath = `${remoteFactoryDir}/settings.json`
    const remoteScriptPath = `${home}/.mio/agent-hooks/droid-hook.sh`
    try {
      const command = wrapPosixHookCommand(remoteScriptPath)
      // Publish the script before config so interrupted installs cannot reference a missing file.
      await writeManagedScriptRemote(sftp, remoteScriptPath, getManagedScript('posix'))

      for (let attempt = 0; ; attempt++) {
        const hooksFile = await readDroidHooksFileRemote(sftp, remoteFactoryDir)
        const settingsSnapshot = await readHooksJsonRemoteWithRaw(sftp, remoteSettingsPath)
        if (!settingsSnapshot.config) {
          return droidHookError(remoteSettingsPath, 'Could not parse remote Factory settings.json')
        }

        const { hooks, settingsHooks, next } = nextDroidConfigFiles(
          {
            hooksFile,
            settingsPath: remoteSettingsPath,
            settings: settingsSnapshot.config,
            settingsRaw: settingsSnapshot.raw
          },
          'droid-hook.sh',
          command
        )
        // A save after the read is kept; re-read and redo the merge on the user's revision.
        if (hooks) {
          const wroteHooks = await writeHooksJsonRemote(sftp, hooksFile.path, hooks, {
            computedFrom: hooksFile.raw
          })
          if (!wroteHooks) {
            if (attempt === 2) {
              return droidHookError(
                hooksFile.path,
                `${hooksFile.path} kept changing while Mio updated it`
              )
            }
            continue
          }
        }
        if (settingsHooks) {
          const wroteSettings = await writeHooksJsonRemote(
            sftp,
            remoteSettingsPath,
            next.settings,
            {
              computedFrom: settingsSnapshot.raw
            }
          )
          if (!wroteSettings) {
            if (attempt === 2) {
              return droidHookError(
                remoteSettingsPath,
                `${remoteSettingsPath} kept changing while Mio updated it`
              )
            }
            continue
          }
        }

        return buildStatus(next, command, 'droid-hook.sh')
      }
    } catch (err) {
      return droidHookError(remoteSettingsPath, err instanceof Error ? err.message : String(err))
    }
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const files = await readDroidConfigFiles()
    if ('agent' in files) {
      return files
    }
    return buildLocalStatus(await writeDroidConfigFiles(files, null))
  }
}

export const droidHookService = new DroidHookService()
