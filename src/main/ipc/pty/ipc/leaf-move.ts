import type { Store } from '../../../persistence/loading-store/store'
import type { MioRuntimeService } from '../../../runtime/mio-runtime'
import { rekeyMovedPaneOwners } from '../../../runtime/terminal/identity/moved-pane-owner-rekey'
import type {
  TerminalLeafMoveRequest,
  TerminalLeafMoveResult
} from '../../../../shared/workspace-layout/terminal-topology/terminal-leaf-move'

/** Durable move first; agent-status and orchestration keys follow only a committed move. */
export async function commitLeafMoveAndRekey(
  deps: {
    store?: { moveTerminalLeafToNewTab?: Store['moveTerminalLeafToNewTab'] }
    runtime?: MioRuntimeService
  },
  request: TerminalLeafMoveRequest
): Promise<TerminalLeafMoveResult> {
  const { worktreeId, sourceTabId, leafId } = request
  const pending = deps.runtime?.pendingPaneMove(worktreeId, sourceTabId, leafId, request.ptyId)
  if (pending) {
    const ptyId = await pending
    if (!ptyId) {
      return { status: 'refused', reason: 'pty_mismatch' }
    }
    request = { ...request, ptyId }
  }
  const admit = () => !deps.runtime?.isPaneReplacing(worktreeId, sourceTabId, leafId)
  const result = (await deps.store?.moveTerminalLeafToNewTab?.(request, admit)) ?? {
    status: 'not_held'
  }
  // A window-only move would still attach the terminal the drag began with.
  if (pending && result.status === 'not_held') {
    return { status: 'refused', reason: 'pty_mismatch' }
  }
  if (result.status !== 'moved') {
    return result
  }
  rekeyMovedPaneOwners(deps.runtime, { ...request, ptyId: result.ptyId })
  return result
}
