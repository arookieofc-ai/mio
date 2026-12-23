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
import { defineMethod, defineStreamingMethod, type RpcContext } from '../../core'
import { projectMovePauseResponseSchema } from '../../../../../shared/project/move/project-move-pause'
import { requireWslDesktop, subscribeWslDesktop, wslMoveSubscriptionId } from './wsl-desktop'

function owner(context: RpcContext) {
  requireWslDesktop(context)
  return desktopWslMoves(context.runtime)
}

export const WSL_MOVE_METHODS = [
  defineMethod({
    name: 'wslMove.preview',
    permission: 'host-admin',
    params: WslMoveParams,
    handler: async (request, context) => {
      const moves = owner(context)
      if (!moves?.acceptsMoves()) {
        return { outcome: 'refused', code: 'wsl_move_unavailable' } as const
      }
      return runAsWslUserAct(request.distro, () => moves.preview(request))
    }
  }),
  defineMethod({
    name: 'wslMove.start',
    permission: 'host-admin',
    params: WslMoveParams,
    handler: async (request, context) => {
      const moves = owner(context)
      if (!moves?.acceptsMoves()) {
        return { outcome: 'refused', code: 'wsl_move_unavailable' } as const
      }
      return runAsWslUserAct(request.distro, () => moves.start(request))
    }
  }),
  defineMethod({
    name: 'wslMove.isRunning',
    permission: 'host-admin',
    params: null,
    handler: (_, context) => !!owner(context) && isWslMoveRunning()
  }),
  defineMethod({
    name: 'wslMove.cancel',
    permission: 'host-admin',
    params: WslDistroParams,
    handler: ({ distro }, context) => !!owner(context) && cancelWslMove(distro)
  }),
  defineMethod({
    name: 'wslMove.listUnfinished',
    permission: 'host-admin',
    params: null,
    handler: (_, context) => owner(context)?.recovery.listUnfinished() ?? []
  }),
  defineMethod({
    name: 'wslMove.listMovedProjects',
    permission: 'host-admin',
    params: null,
    handler: (_, context) => owner(context)?.recovery.listMovedProjects() ?? []
  }),
  defineMethod({
    name: 'wslMove.listPendingRendererRewrites',
    permission: 'host-admin',
    params: null,
    handler: (_, context) => owner(context)?.recovery.listPendingRendererRewrites() ?? []
  }),
  defineMethod({
    name: 'wslMove.recordStoreRewritten',
    permission: 'host-admin',
    params: WslMoveLedgerParams,
    handler: (request, context) =>
      owner(context)?.recovery.recordStoreRewritten(request) ??
      ({ recorded: false, reason: 'gated-off' } as const)
  }),
  defineMethod({
    name: 'wslMove.useProjectHereAgain',
    permission: 'host-admin',
    params: WslMoveUseLocallyParams,
    handler: async (request, context) => {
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
  }),
  defineMethod({
    name: 'wslMove.listOrchestrator',
    permission: 'host-admin',
    params: null,
    handler: (_, context) => owner(context)?.orchestrator.list() ?? []
  }),
  defineMethod({
    name: 'wslMove.orchestratorUserAction',
    permission: 'host-admin',
    params: WslMoveActionParams,
    handler: async ({ distro, action, unsavedWorkspaceIds }, context) => {
      const moves = owner(context)
      if (!moves || (action === 'retry' && !moves.acceptsMoves())) {
        return null
      }
      return moves.orchestrator.userAction(distro, action, { unsavedWorkspaceIds })
    }
  }),
  defineMethod({
    name: 'wslMove.orchestratorProjectOpened',
    permission: 'host-admin',
    params: WslDistroParams,
    handler: ({ distro }, context) => owner(context)?.projectOpened(distro)
  }),
  defineMethod({
    name: 'wslMove.answerOrchestratorSleptPanes',
    permission: 'host-admin',
    params: WslMoveSleptPanesParams,
    handler: ({ requestId, sleptPanes }, context) =>
      owner(context)?.events.answer(context.connectionId, requestId, sleptPanes)
  }),
  defineMethod({
    name: 'wslMove.answerPause',
    permission: 'host-admin',
    params: projectMovePauseResponseSchema,
    handler: (response, context) =>
      owner(context)?.events.answerPause(context.connectionId, response)
  }),
  defineMethod({
    name: 'wslMove.unsubscribe',
    permission: 'host-admin',
    params: null,
    handler: (_, context) => {
      requireWslDesktop(context)
      context.runtime.cleanupSubscription(wslMoveSubscriptionId(context))
    }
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
