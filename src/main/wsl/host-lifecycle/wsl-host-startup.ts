/** Installs the production WSL host service for the miod desktop: real connector, status and pairing plumbing, gates, phone gate. */
import { access } from 'node:fs/promises'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { Store } from '../../persistence/loading-store/store'
import type { BackendServiceCleanup } from '../../backend/service-composition'
import { getProfileUserDataPath } from '../../mio-profiles/profile-storage-paths'
import { getMiodTemplateCandidates } from '../../miod/artifact-slots/miod-artifact-materializer'
import { reconcileWslHostBridgePorts } from '../../../shared/remote-runtime/host-store/runtime-environment-wsl-host-store'
import { getRuntimeEnvironmentStatus } from '../../ipc/runtime-environments/status/runtime-environment-status-probe'
import { closeRemoteRuntimeRequestConnection } from '../../ipc/runtime-environments/connections/runtime-environment-request-connections'
import { clearRuntimeEnvironmentManualDisconnect } from '../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { forgetEnvironmentMetadata } from '../../ipc/runtime-environments/catalog/runtime-environment-metadata-cleanup'
import { WslHostService } from './wsl-host-service'
import { createWslHostConnector } from './wsl-host-connector'
import { wslHostRuntimeAccess } from './wsl-host-runtime-access'
import { wslHostsOptedIn, wslHostsServing } from './wsl-host-gate'
import { releaseUnwantedWslHolders, wslHolderKeepPolicy } from './wsl-orphan-holder-release'
import {
  publishWslHostAddProgress,
  setWslHostPhoneGate,
  setWslHostService
} from './wsl-host-service-instance'
import { isWslHostIdleStopped, withWslHostIdleStop } from './wsl-host-idle-stop'
import { WslHostPhoneGate } from './wsl-host-phone-reach'
import { readWslHostRecordsQuietly } from './wsl-host-connection-record'

/** The packaged miod template this build deploys from; discovered once, before the service starts. */
async function discoverMiodTemplate(): Promise<boolean> {
  for (const candidate of getMiodTemplateCandidates()) {
    if (
      await access(candidate).then(
        () => true,
        () => false
      )
    ) {
      return true
    }
  }
  return false
}

let gatedOffHoldersReleased = false

/**
 * With the gate closed, a launch still releases orphans (no host record, or a pending Remove)
 * but keeps every host's holder: a tester reopening Mio without the gate must not end a live
 * host's sessions. With no holder recorded it touches nothing beyond one folder check.
 */
function releaseHoldersWhileGatedOff(userDataPath: string): void {
  if (gatedOffHoldersReleased) {
    return
  }
  gatedOffHoldersReleased = true
  void releaseUnwantedWslHolders({
    userDataPath,
    isWanted: wslHolderKeepPolicy({ userDataPath, keepHostHolders: true })
  }).catch((error: unknown) => {
    console.warn('[wsl-hosts] Could not release orphaned WSL distro holders:', error)
  })
}

/** Production WSL hosts for the desktop miod path; a disposer undoes everything it installed. */
export async function startDesktopWslHosts(
  _runtime: MioRuntimeService,
  store: Store
): Promise<BackendServiceCleanup> {
  const userDataPath = getProfileUserDataPath
  if (process.platform !== 'win32' || !wslHostsServing()) {
    if (process.platform === 'win32') {
      releaseHoldersWhileGatedOff(userDataPath())
    }
    return () => {}
  }
  // Before any bridge connects or a client lists servers: a crash mid-save must not hide a host.
  try {
    for (const environmentId of reconcileWslHostBridgePorts(userDataPath())) {
      console.warn(`[wsl-hosts] Realigned ${environmentId}'s bridge port with its pairing.`)
    }
  } catch (error) {
    console.warn('[wsl-hosts] Could not check WSL host records against their pairings:', error)
  }
  const serverFiles = await discoverMiodTemplate()
  const runGate = {
    isEnabled: () => wslHostsOptedIn(store.getSettings()),
    hasServerFiles: () => serverFiles
  }
  const created = new WslHostService({
    userDataPath,
    ...runGate,
    // The board itself notifies `onStatusesChanged`; there is no per-status push channel.
    publish: () => {},
    publishAddProgress: publishWslHostAddProgress,
    pairingChanged: (environmentId) => closeRemoteRuntimeRequestConnection(environmentId),
    ready: (environmentId) => {
      void getRuntimeEnvironmentStatus(userDataPath(), environmentId, undefined, {
        reconnect: true
      }).catch(() => {})
    },
    removed: async (environmentId) => {
      closeRemoteRuntimeRequestConnection(environmentId)
      clearRuntimeEnvironmentManualDisconnect(environmentId)
      await forgetEnvironmentMetadata(userDataPath(), environmentId)
    }
  })
  const onChange: typeof created.handleConnectionChange = (distro, connection, status) =>
    created
      .handleConnectionChange(distro, connection, withWslHostIdleStop(distro, connection, status))
      .catch((error: unknown) =>
        console.warn('[wsl-hosts] Could not publish connection change', error)
      )
  const isKnownDistro = async (distro: string): Promise<boolean> =>
    await created.isKnownDistro(distro)
  const connector = createWslHostConnector({
    userDataPath: userDataPath(),
    onChange,
    hasUserVisibleWork: async (distro) => await created.hasUserVisibleWork(distro),
    isKnownDistro,
    runtime: wslHostRuntimeAccess(userDataPath)
  })
  created.attach(connector)
  setWslHostPhoneGate(
    new WslHostPhoneGate({
      statuses: () => created.getStatuses(),
      records: async () => await readWslHostRecordsQuietly(userDataPath()),
      connector,
      // A phone may wake a host Mio itself stopped idle, never one the user stopped.
      wakeIdleStopped: async (environmentId) => {
        if (!isWslHostIdleStopped(environmentId)) {
          return false
        }
        await created.ensureForRuntimeCall(environmentId, () => true, true)
        return true
      },
      ...runGate
    })
  )
  setWslHostService(created)
  const offSettings = store.onSettingsChanged((updates, settings) => {
    if ('experimentalWslHosts' in updates) {
      void created.enabledChanged(wslHostsOptedIn(settings)).catch((error) => {
        console.warn('[wsl-hosts] Could not apply the WSL hosts setting:', error)
      })
    }
  })
  await created.start()
  return async () => {
    offSettings()
    setWslHostService(null)
    setWslHostPhoneGate(null)
    await created.dispose()
  }
}
