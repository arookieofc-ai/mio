import { listWslMovedProjects } from '../../persistence/moving-wsl-projects/desktop-state/wsl-moved-projects'
import {
  isWslMoveCutoverFinished,
  WSL_MOVE_CUTOVER_PHASES,
  type WslMoveCutover
} from '../../../shared/wsl-move/wsl-move-cutover'
import type { WslMoveUnfinished } from '../../../shared/wsl-move/wsl-move-driver-types'
import {
  WSL_MOVE_RENDERER_REWRITE_STORE_IDS,
  type WslMoveRecordStoreRewrittenRequest
} from '../../../shared/wsl-move/wsl-move-renderer-rewrite-types'
import type { Store } from '../../persistence/loading-store/store'
import { scanWslMoveCutovers } from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-cutover-journal'
import {
  resetWslMoveToZero,
  WSL_MOVE_COMMIT_REQUEST_PHASE
} from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-reset'
import { installWslMoveRetention } from '../../persistence/moving-wsl-projects/cutover-recovery/wsl-move-retention'
import {
  listPendingWslMoveRendererRewrites,
  recordWslMoveRendererStoreRewritten,
  runGatedWslMoveDesktopRewritePass
} from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-desktop-rewrite'
import {
  clearWslMoveDesktopRewriteStores,
  registerWslMoveDesktopRewriteStore
} from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-desktop-rewrite-stores'
import {
  registerWslMoveHostAutomationsStore,
  wslMoveAutomationsPending
} from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-host-automations-rewrite'
import {
  disableLocalAutomationsOfEarlierWslMoves,
  registerWslMoveLocalAutomationsStore
} from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-local-automations-rewrite'
import { registerWslMoveMainRewriteStores } from '../../persistence/moving-wsl-projects/desktop-state/wsl-move-main-rewrite-stores'
import { isWslMoveFenceReadable } from '../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import { isWslDistroRegistered } from '../discovery/wsl-distro-registry-id'
import { enableWslHostAutomations } from '../host-lifecycle/wsl-host-automation-enable'
import { wslHostsServing } from '../host-lifecycle/wsl-host-gate'
import { connectWslMoveHost } from './wsl-move-host'
import { createWslMoveRelease } from './wsl-move-release'

async function recoverTransfer(
  userDataPath: string,
  move: Readonly<WslMoveCutover>
): Promise<void> {
  if (
    WSL_MOVE_CUTOVER_PHASES.indexOf(move.phase) >=
    WSL_MOVE_CUTOVER_PHASES.indexOf('destination-committed')
  ) {
    return
  }
  if (move.phase !== WSL_MOVE_COMMIT_REQUEST_PHASE) {
    await resetWslMoveToZero({ userDataPath, destination: null }, move.migrationId)
    return
  }
  const { distro, distroGuid } = move.manifest.source
  const registered = await isWslDistroRegistered(distro, distroGuid)
  if (registered === false) {
    await resetWslMoveToZero(
      { userDataPath, destination: null, destinationUnregistered: true },
      move.migrationId
    )
    return
  }
  if (!registered || !distroGuid) {
    return
  }
  const host = await connectWslMoveHost(userDataPath, distro, 'automatic')
  if (host?.environmentId === move.destinationEnvironmentId && host.distroGuid === distroGuid) {
    await resetWslMoveToZero({ userDataPath, destination: host.catalog }, move.migrationId)
  }
}

export function createWslMoveRecovery(args: {
  onUiRewrite: (keys: string[]) => void
  store: Store
  userDataPath: string
}) {
  const { store, userDataPath } = args
  let stopRetention: (() => void) | undefined
  const ready = () => !!stopRetention && isWslMoveFenceReadable() && wslHostsServing()
  const finishOnDesktop = () => runGatedWslMoveDesktopRewritePass({ userDataPath })
  const release = createWslMoveRelease({ store, userDataPath, ready })
  return {
    ...release,
    ready,
    finishOnDesktop,
    async start() {
      if (!isWslMoveFenceReadable() || !wslHostsServing()) {
        return
      }
      registerWslMoveMainRewriteStores(store, args.onUiRewrite)
      registerWslMoveLocalAutomationsStore(store, userDataPath)
      registerWslMoveHostAutomationsStore(
        {
          enable: (environmentId, automations, signal, onSettled) =>
            enableWslHostAutomations(userDataPath, environmentId, automations, signal, onSettled)
        },
        userDataPath
      )
      for (const id of WSL_MOVE_RENDERER_REWRITE_STORE_IDS) {
        registerWslMoveDesktopRewriteStore({ id, side: 'renderer' })
      }
      for (const move of scanWslMoveCutovers(userDataPath)) {
        try {
          await recoverTransfer(userDataPath, move)
        } catch (error) {
          console.warn('[wsl-move] Keeping interrupted transfer fenced', error)
        }
      }
      await disableLocalAutomationsOfEarlierWslMoves(userDataPath, store)
      await finishOnDesktop()
      stopRetention = installWslMoveRetention({ userDataPath, store })
    },
    listUnfinished(): WslMoveUnfinished[] {
      return ready()
        ? scanWslMoveCutovers(userDataPath)
            .filter((move) => !isWslMoveCutoverFinished(move))
            .map((move) => ({
              migrationId: move.migrationId,
              distro: move.manifest.source.distro,
              automationsPending: wslMoveAutomationsPending(move)
            }))
        : []
    },
    listMovedProjects: () => (ready() ? listWslMovedProjects(store) : []),
    listPendingRendererRewrites: () =>
      ready() ? listPendingWslMoveRendererRewrites(userDataPath) : [],
    recordStoreRewritten: (request: WslMoveRecordStoreRewrittenRequest) =>
      ready()
        ? recordWslMoveRendererStoreRewritten(userDataPath, request)
        : ({ recorded: false, reason: 'gated-off' } as const),
    dispose() {
      stopRetention?.()
      stopRetention = undefined
      clearWslMoveDesktopRewriteStores()
    }
  }
}
