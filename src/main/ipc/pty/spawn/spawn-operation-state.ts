import type { RuntimePtySpawnState, RuntimePtySpawnArgs } from '../runtime/spawn-state'
import type { PaneSpawnOperation } from '../pane/pane-spawn-operation'
import type { ReplacedPaneOwner } from '../pane/replaced-pane-owner'
import type { SleepingAgentLaunchConfig } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { SessionOptionValue } from '../../../../shared/native-chat/input/native-chat-session-options'

export type PtySpawnOperationState = RuntimePtySpawnState & {
  args: RuntimePtySpawnArgs & { attachOnlyView?: unknown }
  replacedPaneOwner?: ReplacedPaneOwner | null
  paneSpawnOperation?: PaneSpawnOperation
}

export type PtySpawnExecutionFacts = {
  sessionId: string | undefined
  paneKey: string | null
  preAllocatedHandle?: string | null
  replacedPaneOwner?: ReplacedPaneOwner | null
  savedResumePaneKey?: string | null
  launchConfig?: SleepingAgentLaunchConfig
  /** Options on the launch command, recorded for the process once it commits. */
  launchSessionOptions?: Readonly<Record<string, SessionOptionValue>>
  suppressRefusedLaunch?: () => void
  validateDispatch?: () => void
  beforeProviderSpawn?: () => void
  reportPtySpawnCommitted?: () => void
}
