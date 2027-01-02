import {
  closeOutcome,
  observeTerminals,
  queueTerminalWorkspaceCommand,
  sleepOutcome,
  terminalLostContact
} from '../../../workspaces/lifecycle/workspace-lifecycle-commands'
import { workspaceMethod } from '../method-by-permission'
import {
  TerminalCloseAll,
  TerminalSleep,
  TerminalStop,
  TerminalStopExact
} from '../../../../../shared/rpc-contract/terminal/terminal-unary-params'

/** Stopping every terminal of a workspace; closing and sleeping them wait in its lifecycle queue. */
export const TERMINAL_WORKSPACE_STOP_METHODS = [
  workspaceMethod('terminal.stop', TerminalStop, async (params, { runtime }) =>
    runtime.stopTerminalsForWorktree(params.worktree)
  ),
  workspaceMethod('terminal.closeAll', TerminalCloseAll, async (params, { runtime }) =>
    queueTerminalWorkspaceCommand(runtime, params.worktree, {
      kind: 'close',
      run: () => runtime.closeTerminalsForWorktree(params.worktree),
      outcome: closeOutcome,
      lostContact: terminalLostContact,
      observe: observeTerminals(runtime, params.worktree)
    })
  ),
  workspaceMethod('terminal.sleep', TerminalSleep, async (params, { runtime }) =>
    queueTerminalWorkspaceCommand(runtime, params.worktree, {
      kind: 'sleep',
      run: () => runtime.sleepTerminalsForWorktree(params.worktree),
      outcome: sleepOutcome,
      lostContact: terminalLostContact,
      observe: observeTerminals(runtime, params.worktree)
    })
  ),
  workspaceMethod('terminal.stopExact', TerminalStopExact, async (params, { runtime }) =>
    runtime.stopExactTerminalsForWorktree(params.worktree, params.expectedPtyIds, {
      keepHistory: params.keepHistory,
      targetOnly: params.targetOnly
    })
  )
] as const
