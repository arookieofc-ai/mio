import type { WslMoveRequest, WslMoveResult } from '../../../shared/wsl-move/wsl-move-driver-types'
import type { WslMoveOrchestratorTrigger } from '../../../shared/wsl-move/wsl-move-orchestrator-types'
import type { Store } from '../../persistence/loading-store/store'
import { getProfileUserDataPath } from '../../mio-profiles/profile-storage-paths'
import { WslMoveOrchestrator } from '../../persistence/moving-wsl-projects/wsl-move-orchestrator'
import { previewWslMove } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver-preview'
import { runWslMove } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { WslHostService } from '../host-lifecycle/wsl-host-service'
import { getWslHostService } from '../host-lifecycle/wsl-host-service-instance'
import {
  runAsWslBridgeMove,
  setWslBridgeOfflineProjectRoots,
  wslBridgeOfflineProjectRoots
} from '../host-lifecycle/wsl-bridge-offline'
import {
  configureWslBridgeOfflinePolicy,
  wslHostsOptedIn,
  wslMoveAutoStartsEnabled,
  wslMoveAutoMovesBridgeProjectsFor
} from '../host-lifecycle/wsl-host-gate'
import { WslMoveDesktopEvents } from './wsl-move-desktop-events'
import { wslMoveDriverDeps } from './wsl-move-driver-deps'
import { hasBridgeProjects, wslMoveOrchestratorPorts } from './wsl-move-orchestrator-ports'
import { createWslMoveRecovery } from './wsl-move-recovery'

function createDesktopMoves(runtime: MioRuntimeService, store: Store, hosts: WslHostService) {
  const userDataPath = getProfileUserDataPath()
  const events = new WslMoveDesktopEvents()
  const recovery = createWslMoveRecovery({
    store,
    userDataPath,
    onUiRewrite: (keys) => events.holdRewrittenFields(keys)
  })
  let disposed = false
  const acceptsMoves = () =>
    !disposed && recovery.ready() && hosts.hasServerFiles() && wslHostsOptedIn(store.getSettings())
  const automatic = () => acceptsMoves() && wslMoveAutoMovesBridgeProjectsFor(store.getSettings())
  const driver = (mode: 'automatic' | 'user') =>
    wslMoveDriverDeps({
      runtime,
      store,
      userDataPath,
      mode,
      events,
      mayPause: () =>
        events.hasSingleWindow() &&
        (mode === 'automatic'
          ? automatic() && wslMoveAutoStartsEnabled(store.getSettings())
          : acceptsMoves()),
      progress: (progress) => events.publish({ type: 'progress', progress }),
      finishOnDesktop: recovery.finishOnDesktop
    })
  const backgroundDriver = driver('automatic')
  const ports = wslMoveOrchestratorPorts({
    driver: backgroundDriver,
    userDriver: driver('user'),
    acceptsMoves,
    hosts,
    events,
    automatic,
    enabled: () =>
      events.hasSingleWindow() && acceptsMoves() && wslMoveAutoStartsEnabled(store.getSettings()),
    release: recovery.releaseFinishedMove
  })
  const orchestrator = new WslMoveOrchestrator(ports)
  const manualRuns = new Set<Promise<WslMoveResult>>()
  async function start(request: WslMoveRequest): Promise<WslMoveResult> {
    const run = runAsWslBridgeMove(request.distro, () => runWslMove(driver('user'), request))
    manualRuns.add(run)
    try {
      return await run
    } finally {
      manualRuns.delete(run)
    }
  }

  function trigger(distro: string, reason: WslMoveOrchestratorTrigger): void {
    if (!ports.autoMoveEnabled()) {
      return
    }
    try {
      if (!hasBridgeProjects(backgroundDriver, distro) && !ports.finishedMove(distro)) {
        return
      }
      void orchestrator
        .trigger(distro, reason)
        .catch((error: unknown) => console.warn('[wsl-move] step failed', error))
    } catch (error) {
      console.warn('[wsl-move] Could not read move state', error)
    }
  }
  let readyHosts = new Set<string>()
  let started = false
  const stopStatus = hosts.onStatusesChanged(() => {
    const ready = new Set<string>()
    for (const status of hosts.getStatuses()) {
      if (status.state === 'ready' && !status.removalPending) {
        ready.add(status.environmentId)
        if (started && !readyHosts.has(status.environmentId)) {
          trigger(status.distro, 'connect')
        }
      }
    }
    readyHosts = ready
  })
  async function scanProjects(): Promise<void> {
    if (disposed || !started || !ports.autoMoveEnabled()) {
      return
    }
    const known = await ports.listKnownDistros()
    for (const distro of known ?? []) {
      trigger(distro, 'startup')
    }
  }
  const stopSettings = store.onSettingsChanged((updates) => {
    if (updates.experimentalWslHosts === true) {
      void scanProjects().catch((error: unknown) =>
        console.warn('[wsl-move] scanning hosts failed', error)
      )
    }
  })

  return {
    orchestrator,
    events,
    recovery,
    acceptsMoves,
    autoMovesEnabled: automatic,
    async hostAddedByUser(distro: string) {
      const released = await orchestrator.hostAddedByUser(distro)
      if (released && ports.isHostReady(distro)) {
        trigger(distro, 'connect')
      }
    },
    preview: (request: WslMoveRequest) =>
      runAsWslBridgeMove(request.distro, () => previewWslMove(driver('user'), request)),
    start,
    projectOpened: (distro: string) => trigger(distro, 'project-opened'),
    windowReady: () => {
      started = true
      void scanProjects().catch((error: unknown) =>
        console.warn('[wsl-move] startup scan failed', error)
      )
    },
    async dispose() {
      disposed = true
      stopSettings()
      stopStatus()
      events.dispose()
      orchestrator.dispose()
      await Promise.allSettled([orchestrator.whenIdle(), ...manualRuns])
      setWslBridgeOfflineProjectRoots(null)
      recovery.dispose()
    }
  }
}

type DesktopMoves = ReturnType<typeof createDesktopMoves>
const owners = new WeakMap<MioRuntimeService, DesktopMoves>()

export function desktopWslMoves(runtime: MioRuntimeService): DesktopMoves | null {
  return owners.get(runtime) ?? null
}

export async function startDesktopWslMoves(
  runtime: MioRuntimeService,
  store: Store
): Promise<() => Promise<void>> {
  const hosts = getWslHostService()
  if (!hosts || process.platform !== 'win32') {
    return async () => {}
  }
  const owner = createDesktopMoves(runtime, store, hosts)
  owners.set(runtime, owner)
  try {
    await owner.orchestrator.ready
    await owner.recovery.start()
    setWslBridgeOfflineProjectRoots(() => wslBridgeOfflineProjectRoots(store))
    configureWslBridgeOfflinePolicy({
      store,
      desktopLauncher: true,
      automaticMovesEnabled: owner.autoMovesEnabled
    })
  } catch (error) {
    owners.delete(runtime)
    await owner.dispose()
    throw error
  }
  return async () => {
    owners.delete(runtime)
    await owner.dispose()
  }
}
