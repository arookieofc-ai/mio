import type { PtySpawnOutcome } from '../spawn/spawn-outcome'
import type { PaneSpawnReservation } from '../pane/spawn-reservation'
import type { PaneSpawnOperation } from '../pane/pane-spawn-operation'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type {
  AgentProviderSessionMetadata,
  SleepingAgentLaunchConfig
} from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { ProjectExecutionRuntimeResolution } from '../../../../shared/execution-host/project-execution-runtime'
import type { StartupCommandDelivery } from '../../../../shared/agent-launch/startup/codex-startup-delivery'
import type { PtySpawnResult } from '../../../providers/pty/spawn-result'
import type { StablePaneOwner } from '../pane/stable-owner'
import type { ReplacedPaneOwner } from '../pane/replaced-pane-owner'

export type PtySpawnIpcArgs = {
  cols: number
  rows: number
  cwd?: string
  env?: Record<string, string>
  envToDelete?: string[]
  command?: string
  commandDelivery?: 'renderer' | 'provider'
  launchConfig?: SleepingAgentLaunchConfig
  resumeProviderSession?: AgentProviderSessionMetadata
  // Untyped on purpose: only `'saved'` marks a resume built from saved facts.
  resumeOrigin?: unknown
  launchToken?: unknown
  launchAgent?: TuiAgent
  trustWorktreeId?: string
  startupCommandDelivery?: StartupCommandDelivery
  connectionId?: string | null
  worktreeId?: string
  sessionId?: string
  // A view attaches to the main-started session or starts nothing.
  attachOnlyView?: boolean
  shellOverride?: string
  projectRuntime?: ProjectExecutionRuntimeResolution
  terminalKittyKeyboardProtocol?: boolean
  terminalColorQueryReplies?: {
    foreground?: unknown
    background?: unknown
  }
  // Declare hidden state before output so main owns startup queries.
  initiallyHidden?: boolean
  // Persist pane binding before returning spawn so an abrupt app kill cannot lose daemon history.
  tabId?: string
  leafId?: string
  // Explicit restart must replace a live owner that ordinary spawn would reattach.
  replacesPtyId?: string
  // Validate untyped placement only through parseTerminalPanePlacement.
  placement?: unknown
  // Accept declared restore intent only through isRestoreSpawnIntent.
  spawnIntent?: unknown
  // Only `true` counts: a window restore no user act asked for.
  wslPassiveRestore?: unknown
  // Validate untyped launch input through AgentLaunch.safeParse.
  agentLaunch?: unknown
  // Options `command` applies; read through readLaunchSessionOptions.
  launchSessionOptions?: unknown
  // Main validates renderer telemetry; retain unknown input types at the IPC boundary.
  telemetry?: {
    agent_kind?: unknown
    launch_source?: unknown
    request_kind?: unknown
  }
}

export type AdoptStablePaneArgs = {
  cols: number
  rows: number
  cwd?: string
  connectionId?: string | null
  worktreeId?: string
  preAllocatedHandle?: string
  tabId: string
  leafId: string
  onAdopted?: (result: PtySpawnResult) => void
  onOutcome?: (outcome: PtySpawnOutcome, operation: PaneSpawnOperation) => void
  completed?: AdoptStablePaneResult
  ownsPaneSpawnReservation?: true
  reservation?: PaneSpawnReservation
  stoppedPtyId?: string
  renderer?: boolean
  signal?: AbortSignal
  spawnFresh?: (operation: PaneSpawnOperation) => Promise<PtySpawnResult>
  /** See StablePaneSpawnContext; adoption holds the pane's reservation through its fresh launch. */
  keepAbsentBinding?: (dead: ReplacedPaneOwner) => void
  attachOnlyView?: true
}

export type AdoptStablePaneResult = {
  operation?: PaneSpawnOperation
  result: PtySpawnResult
  outcome?: PtySpawnOutcome
  owner: StablePaneOwner
  materialized?: true
}
