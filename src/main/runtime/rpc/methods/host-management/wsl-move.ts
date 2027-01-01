import {
  WslDistroParams,
  WslMoveActionParams,
  WslMoveLedgerParams,
  WslMoveParams,
  WslMoveSleptPanesParams,
  WslMoveUseLocallyParams
} from '../../../../../shared/rpc-contract/host-management/wsl-desktop-params'
import {
  cancelWslMove,
  isWslMoveRunning
} from '../../../../persistence/moving-wsl-projects/orchestration/wsl-move-running-moves'
import { runAsWslUserAct } from '../../../../wsl/filesystem/wsl-unc-access-gate'
import { desktopWslMoves } from '../../../../wsl/moves/desktop-wsl-moves'
import { hostAdminMethod } from '../method-by-permission'
import { defineStreamingMethod, type RpcContext } from '../../core'
import { projectMovePauseResponseSchema } from '../../../../../shared/project/move/project-move-pause'
import { requireWslDesktop, subscribeWslDesktop, wslMoveSubscriptionId } from './wsl-desktop'

function owner(context: RpcContext) {
  requireWslDesktop(context)
  return desktopWslMoves(context.runtime)
}

export const WSL_MOVE_METHODS = [
  hostAdminMethod('wslMove.preview', WslMoveParams, async (request, context) => {
    const moves = owner(context)
    if (!moves?.acceptsMoves()) {
      return { outcome: 'refused', code: 'wsl_move_unavailable' } as const
    }
    return runAsWslUserAct(request.distro, () => moves.preview(request))
  }),
  hostAdminMethod('wslMove.start', WslMoveParams, async (request, context) => {
    const moves = owner(context)
    if (!moves?.acceptsMoves()) {
      return { outcome: 'refused', code: 'wsl_move_unavailable' } as const
    }
    return runAsWslUserAct(request.distro, () => moves.start(request))
  }),
  hostAdminMethod(
    'wslMove.isRunning',
    null,
    (_, context) => !!owner(context) && isWslMoveRunning()
  ),
  hostAdminMethod(
    'wslMove.cancel',
    WslDistroParams,
    ({ distro }, context) => !!owner(context) && cancelWslMove(distro)
  ),
  hostAdminMethod(
    'wslMove.listUnfinished',
    null,
    (_, context) => owner(context)?.recovery.listUnfinished() ?? []
  ),
  hostAdminMethod(
    'wslMove.listMovedProjects',
    null,
    (_, context) => owner(context)?.recovery.listMovedProjects() ?? []
  ),
  hostAdminMethod(
    'wslMove.listPendingRendererRewrites',
    null,
    (_, context) => owner(context)?.recovery.listPendingRendererRewrites() ?? []
  ),
  hostAdminMethod(
    'wslMove.recordStoreRewritten',
    WslMoveLedgerParams,
    (request, context) =>
      owner(context)?.recovery.recordStoreRewritten(request) ??
      ({ recorded: false, reason: 'gated-off' } as const)
  ),
  hostAdminMethod(
    'wslMove.useProjectHereAgain',
    WslMoveUseLocallyParams,
    async (request, context) => {
      const moves = owner(context)
      if (!moves) {
        return { released: false, reason: 'gated-off' } as const
      }
      const result = await moves.recovery.useProjectHereAgain(request)
      if (result.released) {
        await moves.orchestrator.releasedByUser(result.distro, 'released-here')
      }
      return result
    }
  ),
  hostAdminMethod(
    'wslMove.listOrchestrator',
    null,
    (_, context) => owner(context)?.orchestrator.list() ?? []
  ),
  hostAdminMethod(
    'wslMove.orchestratorUserAction',
    WslMoveActionParams,
    async ({ distro, action, unsavedWorkspaceIds }, context) => {
      const moves = owner(context)
      if (!moves || (action === 'retry' && !moves.acceptsMoves())) {
        return null
      }
      return moves.orchestrator.userAction(distro, action, { unsavedWorkspaceIds })
    }
  ),
  hostAdminMethod('wslMove.orchestratorProjectOpened', WslDistroParams, ({ distro }, context) =>
    owner(context)?.projectOpened(distro)
  ),
  hostAdminMethod(
    'wslMove.answerOrchestratorSleptPanes',
    WslMoveSleptPanesParams,
    ({ requestId, sleptPanes }, context) =>
      owner(context)?.events.answer(context.connectionId, requestId, sleptPanes)
  ),
  hostAdminMethod('wslMove.answerPause', projectMovePauseResponseSchema, (response, context) =>
    owner(context)?.events.answerPause(context.connectionId, response)
  ),
  hostAdminMethod('wslMove.unsubscribe', null, (_, context) => {
    requireWslDesktop(context)
    context.runtime.cleanupSubscription(wslMoveSubscriptionId(context))
  }),
  defineStreamingMethod({
    name: 'wslMove.subscribe',
    permission: 'host-admin',
    params: null,
    handler: async (_, context, emit) => {
      const moves = owner(context)
      if (!moves) {
        throw new Error('WSL moves are unavailable on this desktop.')
      }
      subscribeWslDesktop(context, 'wslMove', () => {
        emit({ type: 'orchestrator', records: moves.orchestrator.list() })
        return moves.events.subscribe(context.connectionId, emit)
      })
      moves.windowReady()
    }
  })
]
