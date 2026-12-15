import type { PtySpawnOutcome } from '../spawn/spawn-outcome'
import { createPtySpawnState, type PtySpawnState } from '../spawn/pty-spawn-state'
import type { PaneSpawnOperation } from '../pane/pane-spawn-operation'
import type { PtyBindingSourceExpectation } from '../../../persistence/loading-store/store'
import type { TerminalPanePlacement } from '../../../../shared/workspace-layout/terminal-topology/terminal-pane-placement'
import type { PtyRuntimeControllerDeps } from './controller-deps'
import type { RuntimePtyController } from '../../../runtime/terminal/lifecycle/runtime-pty-controller-contract'

export type RuntimePtySpawnState = PtySpawnState & {
  deps: PtyRuntimeControllerDeps
  args: RuntimePtySpawnArgs
  daemonShellOverride: string | undefined
  callerRequestedSessionId: string | undefined
  requestedSessionId: string | undefined
  sessionId: string | undefined
  shouldPersistHostSessionBinding: boolean
  hostSessionBinding:
    | {
        store: NonNullable<PtyRuntimeControllerDeps['store']>
        worktreeId: string
        tabId: string
        leafId: string
        expectedSourceBinding?: PtyBindingSourceExpectation
        placement?: TerminalPanePlacement
      }
    | undefined
  agentResumeUnavailable: boolean
  codexResumeArgvDropped: boolean
  /** The dropped resume owes the user a notice: the pane runs a fresh session. */
  codexResumeUnavailable: boolean
  validateCodexResumeDispatch?: () => void
  materializedPaneKey: string | null
  spawnIdentityPaneKey: string | null
  result: PtySpawnState['result'] & {
    stablePaneOwner?: { handle: string; tabId: string; leafId: string }
  }
  reportPtySpawnCommitted: () => void
}

type ControllerSpawnArgs = Parameters<NonNullable<RuntimePtyController['spawn']>>[0]

export type RuntimePtySpawnArgs = Omit<ControllerSpawnArgs, 'telemetry' | 'adoptedStablePane'> & {
  telemetry?: {
    agent_kind?: unknown
    launch_source?: unknown
    request_kind?: unknown
  }
  adoptedStablePane?: NonNullable<ControllerSpawnArgs['adoptedStablePane']> & {
    operation?: PaneSpawnOperation
    outcome?: PtySpawnOutcome
  }
}

export function createRuntimePtySpawnState(
  deps: PtyRuntimeControllerDeps,
  args: RuntimePtySpawnArgs
): RuntimePtySpawnState {
  return {
    deps,
    args,
    ...createPtySpawnState(args),
    daemonShellOverride: undefined,
    callerRequestedSessionId: undefined,
    requestedSessionId: undefined,
    sessionId: undefined,
    shouldPersistHostSessionBinding: false,
    hostSessionBinding: undefined,
    agentResumeUnavailable: false,
    codexResumeArgvDropped: false,
    codexResumeUnavailable: false,
    materializedPaneKey: null,
    spawnIdentityPaneKey: null,
    reportPtySpawnCommitted: () => {}
  }
}

/** Default-deny (E9): a main-side start is background unless its caller names the user's act; an adopted pane starts nothing. */
export function isRuntimeWslBackgroundStart(ctx: RuntimePtySpawnState): boolean {
  return !ctx.preAdoptedStablePane && ctx.args.wslUserAct !== true
}
