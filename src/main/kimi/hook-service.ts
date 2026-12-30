import { rethrowFileWriteError } from '../filesystem/file-write-error'
import { chmod, copyFile, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, posix as pathPosix } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { buildStandardAgentHookScript } from '../agent-hooks/installation/scripts/standard-agent-hook-script'
import { buildPosixFormAgentHookPostCommand } from '../agent-hooks/installation/scripts/hook-post-command'
import { createManagedCommandMatcher } from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import { wrapPosixHookCommand } from '../agent-hooks/installation/commands/posix-hook-command'
import { wrapLocalHookCommand as getManagedCommand } from '../agent-hooks/installation/commands/local-hook-command'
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
  applyManagedKimiHooks,
  KIMI_HOOK_EVENTS,
  inspectManagedKimiHooks,
  removeManagedKimiHooks
} from './kimi-hook-config-toml'

// Honor the same KIMI_CODE_HOME as the CLI and session scanner.
function getKimiHome(): string {
  return process.env.KIMI_CODE_HOME?.trim() || join(homedir(), '.kimi-code')
}

function getConfigPath(): string {
  return join(getKimiHome(), 'config.toml')
}

const UNMERGEABLE_CONFIG_DETAIL =
  "Could not add Mio's [[hooks]] without making Kimi config.toml invalid. Remove the inline `hooks = [...]` line from config.toml or convert it to [[hooks]] tables, then restart Mio."

// Kimi uses cmd.exe on Windows and sh elsewhere; Git Bash is only for its Shell tool.
const POSIX_SCRIPT_FILE_NAME = 'kimi-hook.sh'
const WINDOWS_SCRIPT_FILE_NAME = 'kimi-hook.cmd'

// Share ownership across status/install/remove/orphan recovery, including legacy .sh entries on Windows.
const isManagedKimiCommand = createManagedCommandMatcher(POSIX_SCRIPT_FILE_NAME)

function getManagedScriptPath(): string {
  return getSharedManagedScriptPath(
    process.platform === 'win32' ? WINDOWS_SCRIPT_FILE_NAME : POSIX_SCRIPT_FILE_NAME
  )
}

export { getManagedCommand }

function getManagedScript(target: 'local' | 'posix' = 'local'): string {
  return buildStandardAgentHookScript('kimi', target, {
    posixPostCommand: buildPosixFormAgentHookPostCommand
  })
}

/** Empty means missing; null means unreadable and must surface an error. */
async function readConfigToml(configPath: string): Promise<string | null> {
  try {
    return await readFile(configPath, 'utf-8')
  } catch (error) {
    return isDefinitiveAbsence(error) ? '' : null
  }
}

// An open value can hide an older block or swallow a new one until the file is repaired.
function checkedKimiConfig(
  configPath: string,
  text: string | null,
  location: 'local' | 'remote'
): { text: string; events: Set<string> } | AgentHookInstallStatus {
  const hooks = text === null ? null : inspectManagedKimiHooks(text, isManagedKimiCommand)
  if (text !== null && hooks?.complete && !hooks.unsafe) {
    return { text, events: hooks.events }
  }
  return {
    agent: 'kimi',
    state: 'error',
    configPath,
    managedHooksPresent: hooks?.present ?? false,
    ...(location === 'local' && !hooks?.unsafe ? { failureKind: hooks ? 'parse' : 'read' } : {}),
    detail:
      text === null
        ? 'Could not read Kimi config.toml'
        : hooks?.unsafe
          ? 'Could not safely update a hand-edited Mio hook. Check its [[hooks]] table in config.toml.'
          : 'Could not verify Kimi hooks. Close the unfinished string or array in config.toml and try again.'
  }
}

// Atomic replacement protects interrupted writes; a rolling backup permits recovery.
async function writeConfigToml(configPath: string, text: string): Promise<void> {
  const dir = dirname(configPath)
  await mkdir(dir, { recursive: true })
  // Atomic rename gives the config the temp file's mode.
  let mode = 0o600
  try {
    if ((await readFile(configPath, 'utf-8')) === text) {
      return
    }
  } catch {}
  try {
    mode = (await stat(configPath)).mode & 0o777
  } catch (error) {
    // Concurrent deletion leaves no mode to preserve; other errors must propagate.
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
  const tmpPath = join(dir, `.${Date.now()}-${randomUUID()}.tmp`)
  try {
    await writeFile(tmpPath, text, { encoding: 'utf-8', mode: 0o600 })
    await chmod(tmpPath, mode)
    try {
      await copyFile(configPath, `${configPath}.bak`)
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
    await rename(tmpPath, configPath)
  } catch (error) {
    rethrowFileWriteError(error, configPath)
  } finally {
    try {
      await unlink(tmpPath)
    } catch {
      // best effort
    }
  }
}

function buildStatus(present: Set<string>, configPath: string): AgentHookInstallStatus {
  const missing = KIMI_HOOK_EVENTS.filter((event) => !present.has(event))
  let state: AgentHookInstallState
  let detail: string | null
  if (missing.length === 0) {
    state = 'installed'
    detail = null
  } else if (present.size === 0) {
    state = 'not_installed'
    detail = null
  } else {
    state = 'partial'
    detail = `Managed hook missing for events: ${missing.join(', ')}`
  }
  return { agent: 'kimi', state, configPath, managedHooksPresent: present.size > 0, detail }
}

export class KimiHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getManagedScriptPath(), getManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const config = checkedKimiConfig(configPath, await readConfigToml(configPath), 'local')
    if (!('text' in config)) {
      return config
    }
    return buildStatus(config.events, configPath)
  }

  async install(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const config = checkedKimiConfig(configPath, await readConfigToml(configPath), 'local')
    if (!('text' in config)) {
      return config
    }
    const scriptPath = getManagedScriptPath()
    const next = applyManagedKimiHooks(
      config.text,
      getManagedCommand(scriptPath),
      isManagedKimiCommand
    )
    if (next?.installed) {
      // Write the script first so config.toml never points at a missing script.
      await restoreManagedScript(scriptPath, getManagedScript())
    }
    // A refused merge still writes the repaired text that drops a stale duplicate block.
    if (next) {
      await writeConfigToml(configPath, next.text)
    }
    if (!next?.installed) {
      console.warn(
        `[agent-hooks] Kimi managed hook install failed for ${configPath}: ${UNMERGEABLE_CONFIG_DETAIL}`
      )
      return {
        agent: 'kimi',
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: UNMERGEABLE_CONFIG_DETAIL
      }
    }
    return await this.getStatus()
  }

  // Remote hooks assume POSIX sh.
  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const remoteConfigPath = pathPosix.join(remoteHome, '.kimi-code', 'config.toml')
    const remoteScriptPath = pathPosix.join(
      remoteHome,
      '.mio',
      'agent-hooks',
      POSIX_SCRIPT_FILE_NAME
    )
    try {
      // Kimi creates config lazily; a missing remote file starts empty.
      const config = checkedKimiConfig(
        remoteConfigPath,
        (await readTextFileRemote(sftp, remoteConfigPath)) ?? '',
        'remote'
      )
      if (!('text' in config)) {
        return config
      }
      const next = applyManagedKimiHooks(
        config.text,
        wrapPosixHookCommand(remoteScriptPath),
        isManagedKimiCommand
      )
      if (!next?.installed) {
        if (next) {
          await writeTextFileRemoteAtomic(sftp, remoteConfigPath, next.text)
        }
        throw new Error(UNMERGEABLE_CONFIG_DETAIL)
      }
      // Write the script first so config.toml never points at a missing script.
      await writeManagedScriptRemote(sftp, remoteScriptPath, getManagedScript('posix'))
      await writeTextFileRemoteAtomic(sftp, remoteConfigPath, next.text)
      return {
        agent: 'kimi',
        state: 'installed',
        configPath: remoteConfigPath,
        managedHooksPresent: true,
        detail: null
      }
    } catch (err) {
      return {
        agent: 'kimi',
        state: 'error',
        configPath: remoteConfigPath,
        managedHooksPresent: false,
        detail: err instanceof Error ? err.message : String(err)
      }
    }
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const config = checkedKimiConfig(configPath, await readConfigToml(configPath), 'local')
    if (!('text' in config)) {
      return config
    }
    const { text: nextText, changed } = removeManagedKimiHooks(config.text, isManagedKimiCommand)
    if (changed) {
      await writeConfigToml(configPath, nextText)
    }
    return await this.getStatus()
  }
}

export const kimiHookService = new KimiHookService()
