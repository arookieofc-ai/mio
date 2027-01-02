import { createProfileStateStoreForStartup } from '../../persistence/profile-state/startup/profile-state-startup-authority'
import type { ProfileStateStoreFactoryResult } from '../../persistence/profile-state/startup/profile-state-store-factory'
import { ensureActiveMioProfile } from '../../mio-profiles/profile-index-store'
import { initializeTeamCapabilities } from '../../mio-profiles/cloud-auth/initialize-team-capabilities'
import { migratePreviousProfileFiles } from '../../mio-profiles/migrate-mio-profile-files'
import { initMioProfilePaths } from '../../mio-profiles/profile-storage-paths'
import { initSshHostKeyStoreFile } from '../../ssh/host-keys/ssh-host-key-store'
import { initMiodHeldFenceTokenFile } from '../../managed-server/activation/miod-held-fence-tokens'
import { emitMiodProfileStateAuthoritySelected } from './miod-profile-state-telemetry'
import { isWslHostMiodProcess } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import { recordMiodServedProfile } from '../miod-served-profile'

/** WSL hosts are held to a per-distro memory budget; the idle writer thread costs ~13-15 MB. */
export const WSL_HOST_PROFILE_WRITER_IDLE_STOP_MS = 60_000

/** SSH hosts and the desktop keep their writer thread running. */
export function miodProfileWriterIdleStopMs(
  isWslHost: () => boolean = isWslHostMiodProcess
): number | undefined {
  return isWslHost() ? WSL_HOST_PROFILE_WRITER_IDLE_STOP_MS : undefined
}

type MiodProfileStateStartup = {
  store: ProfileStateStoreFactoryResult['store']
  authority: {
    backend: ProfileStateStoreFactoryResult['backend']
    classification: ProfileStateStoreFactoryResult['classification']
    authority_mode: 'sqlite-established'
    runtime: 'miod'
    migrated: boolean
  }
}

export async function createMiodProfileStateStartup(
  userDataPath: string,
  { desktopLauncher, localDesktop }: { desktopLauncher: boolean; localDesktop: boolean }
): Promise<MiodProfileStateStartup> {
  await migratePreviousProfileFiles(userDataPath)
  initMioProfilePaths()
  const profile = ensureActiveMioProfile(userDataPath)
  await initializeTeamCapabilities(userDataPath, profile.profile)
  // As main does: install the access gate's mapped-drive checks, then seed saved drive answers,
  // before the store loads, so a backend or miod core gates a WSL-mapped project like main.
  const { loadWslMappedDriveStartup } =
    await import('../../wsl/filesystem/wsl-mapped-drive-startup')
  const classifyProjectDrives = await loadWslMappedDriveStartup(userDataPath)
  // Real persistence avoids falsely empty RPCs; headless authority keeps automations owned by this host.
  const result = await createProfileStateStoreForStartup({
    userDataPath,
    dataFile: profile.dataFile,
    databaseFile: profile.stateDatabaseFile,
    profileId: profile.profile.id,
    runtime: 'miod',
    storageAuthority: 'runtime',
    initializeHomeWorkspace: localDesktop,
    serverProfile: !localDesktop,
    writerIdleStopMs: miodProfileWriterIdleStopMs()
  })
  const authority = {
    backend: result.backend,
    classification: result.classification,
    authority_mode: 'sqlite-established' as const,
    runtime: 'miod' as const,
    migrated: result.migrated
  }
  try {
    if (process.platform === 'win32') {
      const { loadWslHostLaunchState } =
        await import('../../wsl/host-lifecycle/wsl-host-launch-state')
      await loadWslHostLaunchState(userDataPath)
    }
    // Before any scan, sweep or restore reads a project's drive: only a known WSL letter is gated.
    await classifyProjectDrives(result.store)
    if (process.platform === 'win32' && desktopLauncher) {
      await import('../../workspaces/catalog/windows-separator-startup')
        .then(({ rekeyWindowsSeparatorWorktreesAtStartup }) =>
          rekeyWindowsSeparatorWorktreesAtStartup(result.store)
        )
        .catch((error: unknown) => console.error('[worktrees] startup re-key failed:', error))
    }
    initSshHostKeyStoreFile(profile.dataFile)
    initMiodHeldFenceTokenFile(profile.dataFile)
    emitMiodProfileStateAuthoritySelected(authority)
    recordMiodServedProfile(profile.profile.id)
    if (localDesktop) {
      await import('../../settings-file/settings-file-startup')
        .then(({ startSettingsFile }) =>
          startSettingsFile(result.store, userDataPath, profile.profile.id)
        )
        .catch((error: unknown) => console.error('[settings-file] startup failed:', error))
    }
    return { store: result.store, authority }
  } catch (error) {
    try {
      await result.store.freezeWritesAsync()
    } catch (closeError) {
      console.error(
        '[persistence] Failed to close profile persistence after startup failure:',
        closeError
      )
    }
    throw error
  }
}
