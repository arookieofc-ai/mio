import { mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type { AgentHookInstallStatus } from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import { getManagedHooksStatus } from '../agent-hooks/installation/configuration/managed-hooks-status'
import { resolveGrokHomeDir } from '../../shared/agent-hook-listener/providers/grok/grok-session-paths'
import { readHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-read'
import { writeHooksJsonAsync } from '../agent-hooks/installation/configuration/hooks-json-write-async'
import {
  refreshManagedScriptIfPresent,
  restoreManagedScript
} from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import { hasErrorCode } from '../daemon/endpoint/identity/daemon-process-inspection'
import { isMioOwnedRemnant, removeManagedGrokHookEntries } from './grok-hook-config-cleanup'
import { removeGrokHookBackupEntriesAsync } from './grok-hook-backup-cleanup'
import { buildInstalledGrokConfig, GROK_EVENTS } from './grok-hook-config'
import { installRemoteGrokHook } from './grok-hook-remote-install'
import {
  getGrokManagedCommand,
  getGrokManagedScript,
  getGrokManagedScriptFileName,
  getGrokManagedScriptPath
} from './grok-hook-script'
import {
  isGrokHookConfigSymlink,
  readGrokHookConfigSnapshot,
  removeGrokHookConfigIfUnchanged,
  writeGrokHookConfigIfUnchanged
} from './grok-hook-config-file'
import {
  hasRegisteredGrokHookOwner,
  registerGrokHookOwner,
  releaseGrokHookOwnerAndCheckForPeers,
  unregisterGrokHookOwner
} from './grok-hook-owners'
import {
  clearGrokSymlinkCleanupMarker,
  matchesRecordedGrokSymlinkCleanup,
  recordGrokSymlinkCleanup
} from './grok-hook-symlink-cleanup-marker'

function getConfigPath(): string {
  // Use Grok's selected home and a dedicated managed file so unrelated user hook files stay untouched.
  return join(resolveGrokHomeDir(), 'hooks', 'mio-status.json')
}

async function readGrokHookConfigRaw(configPath: string): Promise<string | null> {
  try {
    return await readFile(configPath, 'utf8')
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) {
      return null
    }
    throw error
  }
}

function notInstalledStatus(
  configPath: string,
  detail: string | null = null
): AgentHookInstallStatus {
  return {
    agent: 'grok',
    state: detail ? 'error' : 'not_installed',
    configPath,
    managedHooksPresent: false,
    detail
  }
}

export class GrokHookService {
  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(getGrokManagedScriptPath(), getGrokManagedScript())
  }

  async getStatus(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getGrokManagedScriptPath()
    const config = await readHooksJsonAsync(configPath)
    if (!config) {
      return {
        agent: 'grok',
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: 'Could not parse Grok hook config'
      }
    }

    return getManagedHooksStatus(
      'grok',
      config,
      configPath,
      getGrokManagedCommand(scriptPath),
      GROK_EVENTS
    )
  }

  async install(options?: { userInitiated?: boolean }): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const scriptPath = getGrokManagedScriptPath()
    const snapshot = await readGrokHookConfigSnapshot(configPath)
    const config = snapshot.config
    if (!config) {
      return {
        agent: 'grok',
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: 'Could not parse Grok hook config'
      }
    }

    // Empty configs mean user opt-out unless explicitly re-enabled or matched to Mio's own symlink-cleanup marker.
    const configIsSymlink = await isGrokHookConfigSymlink(configPath)
    const reinstallsOwnSymlinkCleanup =
      configIsSymlink &&
      snapshot.raw !== null &&
      (await matchesRecordedGrokSymlinkCleanup(configPath, snapshot.raw))
    if (
      options?.userInitiated !== true &&
      snapshot.raw !== null &&
      Object.keys(config.hooks ?? {}).length === 0 &&
      !reinstallsOwnSymlinkCleanup
    ) {
      return await this.getStatus()
    }

    buildInstalledGrokConfig(
      config,
      getGrokManagedCommand(scriptPath),
      getGrokManagedScriptFileName()
    )
    await restoreManagedScript(scriptPath, getGrokManagedScript())
    await mkdir(dirname(configPath), { recursive: true })
    if ((await readGrokHookConfigRaw(configPath)) !== snapshot.raw) {
      return notInstalledStatus(configPath, 'Grok hook config changed during installation')
    }
    const ownsWindowsHook = process.platform === 'win32'
    try {
      if (ownsWindowsHook) {
        await registerGrokHookOwner()
      }
      await writeHooksJsonAsync(configPath, config)
      if (configIsSymlink) {
        await clearGrokSymlinkCleanupMarker(configPath)
      }
      return await this.getStatus()
    } catch (error) {
      if (ownsWindowsHook) {
        await unregisterGrokHookOwner()
      }
      throw error
    }
  }

  async installRemote(
    sftp: SFTPWrapper,
    remoteHome: string,
    remoteGrokHome?: string
  ): Promise<AgentHookInstallStatus> {
    return await installRemoteGrokHook(
      sftp,
      remoteHome,
      remoteGrokHome,
      getGrokManagedScript('posix')
    )
  }

  async remove(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    if (process.platform === 'win32') {
      await unregisterGrokHookOwner()
    }
    await clearGrokSymlinkCleanupMarker(configPath)
    const snapshot = await readGrokHookConfigSnapshot(configPath)
    const config = snapshot.config
    if (!config) {
      return notInstalledStatus(configPath, 'Could not parse Grok hook config')
    }
    if (snapshot.raw === null) {
      return notInstalledStatus(configPath)
    }
    const cleanup = removeManagedGrokHookEntries(config, getGrokManagedScriptFileName())
    if (!cleanup.removedAny) {
      return notInstalledStatus(configPath)
    }
    if ((await readGrokHookConfigRaw(configPath)) !== snapshot.raw) {
      return notInstalledStatus(configPath, 'Grok hook config changed during cleanup')
    }
    // Preserve user-owned symlinks: strip entries through their target instead of unlinking the link.
    await (isMioOwnedRemnant(cleanup.config) && !(await isGrokHookConfigSymlink(configPath))
      ? rm(configPath, { force: true })
      : writeHooksJsonAsync(configPath, cleanup.config))
    await removeGrokHookBackupEntriesAsync(configPath)
    return notInstalledStatus(configPath)
  }

  async removeAsync(): Promise<AgentHookInstallStatus> {
    const configPath = getConfigPath()
    const ownsWindowsHook = process.platform === 'win32'
    let peerOwnsWindowsHook = false
    const releaseOwner = async (): Promise<boolean> => {
      peerOwnsWindowsHook = await releaseGrokHookOwnerAndCheckForPeers()
      return !peerOwnsWindowsHook
    }
    const mutationOptions = ownsWindowsHook
      ? {
          beforeHold: releaseOwner,
          shouldCommit: async () => !(await hasRegisteredGrokHookOwner())
        }
      : undefined
    const snapshot = await readGrokHookConfigSnapshot(configPath)
    if (!snapshot.config) {
      if (ownsWindowsHook) {
        await releaseOwner()
      }
      return notInstalledStatus(configPath, 'Could not parse Grok hook config')
    }
    if (snapshot.raw === null) {
      if (ownsWindowsHook) {
        await releaseOwner()
      }
      return notInstalledStatus(configPath)
    }
    const cleanup = removeManagedGrokHookEntries(snapshot.config, getGrokManagedScriptFileName())
    if (!cleanup.removedAny) {
      if (ownsWindowsHook) {
        await releaseOwner()
      }
      return notInstalledStatus(configPath)
    }
    const configIsSymlink = await isGrokHookConfigSymlink(configPath)
    const unlinkable = isMioOwnedRemnant(cleanup.config) && !configIsSymlink
    const serialized = `${JSON.stringify(cleanup.config, null, 2)}\n`
    const updated = unlinkable
      ? await removeGrokHookConfigIfUnchanged(configPath, snapshot.raw, mutationOptions)
      : await writeGrokHookConfigIfUnchanged(configPath, snapshot.raw, serialized, mutationOptions)
    if (peerOwnsWindowsHook) {
      return await this.getStatus()
    }
    if (updated && configIsSymlink) {
      await recordGrokSymlinkCleanup(configPath, serialized)
    }
    if (updated) {
      await removeGrokHookBackupEntriesAsync(configPath)
    }
    return updated
      ? notInstalledStatus(configPath)
      : notInstalledStatus(configPath, 'Grok hook config changed during cleanup')
  }
}

export const grokHookService = new GrokHookService()
