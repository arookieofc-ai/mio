import type { RuntimeTerminalAttention } from '../../../terminal/runtime/runtime-terminal-contracts'
import type { PaintedRestorePane } from '../../../terminal/replay/painted-restore-ack'
import type { MainTerminalBufferSnapshot } from '../../../terminal/replay/terminal-buffer-snapshot'
import type {
  PtyFencedTerminationRequest,
  PtyFencedTerminationOutcome
} from '../../../terminal/pty/lifecycle/pty-fenced-termination'
import type { ResourceViewAdmission } from '../../../diagnostics/resource-view-admission'
import type { SpawnIntent } from '../../../terminal/pty/admission/spawn-admission-contract'
import type { PtySessionConnectResult } from '../../../terminal/pty/lifecycle/pty-session-connect-result'
import type {
  AgentProviderSessionMetadata,
  SleepingAgentLaunchConfig
} from '../../../agent-session/lifecycle/agent-session-resume'
import type { StartupCommandDelivery } from '../../../agent-launch/startup/codex-startup-delivery'
import type { TerminalInputKind } from '../../../terminal/input/terminal-input-kind'
import type {
  TerminalLeafMoveRequest,
  TerminalLeafMoveResult
} from '../../../workspace-layout/terminal-topology/terminal-leaf-move'
import type { ProjectExecutionRuntimeResolution } from '../../../execution-host/project-execution-runtime'
import type {
  PtyListedSession,
  PtySessionListScope,
  PtySessionLifecycle
} from '../../../terminal/pty/lifecycle/pty-listed-session'
import type { PtyRendererDeliveryDebugSnapshot } from '../../../terminal/pty/diagnostics/pty-delivery-diagnostics'
import type { PtyModelRestoreNeededEvent } from '../../../terminal/replay/pty-model-restore-marker'
import type {
  PtyRendererDeliveryHealthReply,
  PtyRendererDeliveryStateReport
} from '../../../terminal/pty/diagnostics/pty-renderer-delivery-health'
import type {
  AgentKind,
  LaunchSource,
  RequestKind
} from '../../../telemetry/schemas/telemetry-property-schemas'
import type { TerminalSideEffectBatch } from '../../../terminal/output/terminal-side-effect-facts'
import type { TerminalViewAttributes } from '../../../terminal/protocol/queries/terminal-view-attributes'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import type { TerminalPanePlacement } from '../../../workspace-layout/terminal-topology/terminal-pane-placement'
import type { AgentPaneLaunchRequest } from '../../../agent-launch/contracts/agent-pane-launch-request'
import type { PtyManagementApi } from './pty-management-api'
import type { TerminalProcessInspection } from '../../../terminal/pty/lifecycle/terminal-process-inspection'
import type { CodexSharedServerStatus } from '../../../agent-launch/startup/codex-shared-server-command'
import type {
  NewerDaemonHeldScreen,
  NewerDaemonReopenResult
} from '../../../terminal/daemon/newer-daemon-hold'
import type { SessionOptionValue } from '../../../native-chat/input/native-chat-session-options'
import type { TerminalBufferKind } from '../../../terminal/predictive-echo/contracts'

export type PtyApi = {
  spawn: (opts: {
    cols: number
    rows: number
    cwd?: string
    env?: Record<string, string>
    envToDelete?: string[]
    command?: string
    commandDelivery?: 'renderer' | 'provider'
    launchConfig?: SleepingAgentLaunchConfig
    resumeProviderSession?: AgentProviderSessionMetadata
    resumeOrigin?: 'saved'
    launchToken?: string
    launchAgent?: TuiAgent
    trustWorktreeId?: string
    startupCommandDelivery?: StartupCommandDelivery
    connectionId?: string | null
    worktreeId?: string
    sessionId?: string
    shellOverride?: string
    projectRuntime?: ProjectExecutionRuntimeResolution
    terminalKittyKeyboardProtocol?: boolean
    terminalColorQueryReplies?: { foreground?: string; background?: string }
    // Set before the first byte so the delivery gate owns spawn-time queries.
    initiallyHidden?: boolean
    // Layout-owner build: attach to `sessionId` or start nothing; older mains ignore it.
    attachOnlyView?: boolean
    // Main persists the pane-to-PTY binding before replying so SIGKILL cannot lose ownership.
    tabId?: string
    leafId?: string
    // Stop this PTY before restarting; otherwise a live pane owner is reattached.
    replacesPtyId?: string
    // Which tab and leaf a fresh PTY joins; older mains ignore it.
    placement?: TerminalPanePlacement
    // Visible restores are `user-resume`, hidden ones `automatic-restore`; the fork gate validates.
    spawnIntent?: SpawnIntent
    // A restore no user act asked for; main holds it for a stopped WSL distro. Older mains ignore it.
    wslPassiveRestore?: true
    agentLaunch?: AgentPaneLaunchRequest
    // The options `command` applies; older mains ignore it.
    launchSessionOptions?: Record<string, SessionOptionValue>
    // Main emits agent_started only after a successful spawn.
    telemetry?: { agent_kind: AgentKind; launch_source: LaunchSource; request_kind: RequestKind }
  }) => Promise<
    PtySessionConnectResult & {
      /** Host verdict on the shell-ready marker; absent when the execution host predates the field. */
      shellReadyArmed?: boolean
    }
  >
  write: (id: string, data: string, inputKind: TerminalInputKind) => void
  /** Genuine xterm input admitted by a local or remote transport; carries no terminal bytes. */
  noteUserInput?: () => void
  /** `requireWriteSettlement` waits for the provider's acknowledgment on any provider. */
  writeAccepted: (
    id: string,
    data: string,
    inputKind: TerminalInputKind,
    options?: { requireWriteSettlement?: true; requireStartupDialog?: string }
  ) => Promise<boolean>
  onWriteUnavailable?: (callback: (payload: { id: string }) => void) => () => void
  resize: (id: string, cols: number, rows: number) => void
  claimViewport: (id: string, cols: number, rows: number) => void
  /** Who besides this window is viewing or typing into these PTYs; empty for unknown ids. */
  getTerminalAttention: (ids: string[]) => Promise<Record<string, RuntimeTerminalAttention>>
  reportGeometry: (id: string, cols: number, rows: number) => void
  signal: (id: string, signal: string) => void
  clearBuffer: (id: string) => void
  resetInputModes: (id: string) => void
  killFenced: (request: PtyFencedTerminationRequest) => Promise<PtyFencedTerminationOutcome>
  /** `replaced` stops a restarted pane's old PTY without retiring the pane. */
  kill: (id: string, opts?: { keepHistory?: boolean; replaced?: boolean }) => Promise<void>
  /** Whether Agent Sleep may stop this terminal now (main refuses while orchestration mail or a pending
   *  Dispatch waits), and the handle its pane answers to, kept on the sleep record across restarts. */
  sleepAdmitted: (
    id: string,
    paneKey: string
  ) => Promise<{ admitted: boolean; terminalHandle: string | null }>
  /** Acknowledge the pane that actually painted the restored frame. */
  ackColdRestore: (id: string, pane?: PaintedRestorePane) => void
  /** Hidden-output recovery painted main's snapshot; retires the hidden-delivery drop latch. */
  ackHiddenOutputRestoreApplied: (id: string, hiddenDropEpisode?: number) => void
  ackData: (id: string, charCount: number, processedChars?: number) => void
  onDeliveryResyncRequest: (callback: (payload: { requestId: number }) => void) => () => void
  respondDeliveryResync: (payload: {
    requestId: number
    processedCharsByPty: Record<string, number>
  }) => void
  /** Invoke still reaches main when main-to-renderer push delivery is broken. */
  reportRendererDeliveryState: (
    report: PtyRendererDeliveryStateReport
  ) => Promise<PtyRendererDeliveryHealthReply>
  /** Distinguishes a detached pty:data listener from a dead push channel. */
  getPtyDataListenerCount: () => number
  /** Releases sends main held until this page registered its pty:data dispatcher. */
  rendererDispatcherReady: () => void
  setActiveRendererPty: (id: string, active: boolean) => void
  setRendererPtyVisible: (id: string, visible: boolean) => void
  /** Hidden panes may skip renderer bytes after model ingestion; reveal restores a snapshot. */
  setHiddenRendererPty: (id: string, hidden: boolean, retainGraphics?: boolean) => void
  /** Ref-counted raw-byte consumers suppress the hidden-delivery gate. */
  setPtyDeliveryInterest: (id: string, interested: boolean) => void
  /** Main uses the composed appearance for hidden-PTY OSC/DSR color replies. */
  publishTerminalViewAttributes: (attributes: TerminalViewAttributes) => void
  hasChildProcesses: (id: string) => Promise<boolean>
  getForegroundProcess: (id: string) => Promise<string | null>
  inspectProcess: (
    id: string,
    options?: {
      expectedIncarnationId?: string
      scanChildProcesses?: boolean
      steadyState?: boolean
      jobMembershipOnly?: boolean
      foregroundOnly?: boolean
    }
  ) => Promise<TerminalProcessInspection>
  confirmForegroundProcess: (id: string) => Promise<string | null>
  /** Local panes only; never joined for any other pane. */
  isCodexOnSharedServer: (id: string) => Promise<CodexSharedServerStatus>
  /** Runs the fix with the pane's own Codex; true only once verified. Local panes only. */
  disableCodexSharedServerAutoStart: (id: string) => Promise<boolean>
  stopCodexSharedServer: (id: string) => Promise<boolean>
  /** True only for local panes missing the daemon claude function and using a deselected account. */
  openedBeforeClaudeAccounts: (
    id: string,
    target: { runtime: 'host' } | { runtime: 'wsl'; wslDistro: string }
  ) => Promise<boolean>
  /** Checks saved Claude config for local host panes; false for other panes. */
  claudeDiffPanelMayAutoOpen: (
    id: string,
    target: { runtime: 'host' } | { runtime: 'wsl'; wslDistro: string }
  ) => Promise<boolean>
  /** A held local session's last saved screen, read without spawning. */
  readNewerDaemonHeldScreen: (sessionId: string) => Promise<NewerDaemonHeldScreen | null>
  /** Stops the newer daemons; reopened only once each is confirmed exited. */
  reopenNewerDaemonTerminals: () => Promise<NewerDaemonReopenResult>
  getCwd: (id: string) => Promise<string>
  getSize: (id: string) => Promise<{ cols: number; rows: number } | null>
  listSessions: (
    scope?: PtySessionListScope,
    admission?: ResourceViewAdmission
  ) => Promise<PtyListedSession[]>
  getAuthoritativeBufferSnapshotCapabilities?: (
    ids: string[]
  ) => Promise<{ id: string; authoritative: boolean | null }[]>
  /** Local sessions the provider answers are absent; omitted where no local main owns sessions. */
  getGoneSessionIds?: (ids: string[]) => Promise<string[]>
  hasPty: (id: string) => Promise<boolean | null>
  moveLeafToNewTab: (request: TerminalLeafMoveRequest) => Promise<TerminalLeafMoveResult>
  getMainBufferSnapshot: (
    id: string,
    opts?: { scrollbackRows?: number }
  ) => Promise<MainTerminalBufferSnapshot | null>
  /** Commands that give one screen of a rebuilt view the Kitty images its placeholder cells name. */
  getPlaceholderImages?: (
    id: string,
    imageIds: number[],
    screen: TerminalBufferKind,
    paintedSeq?: number,
    expectedIncarnationId?: string
  ) => Promise<string[]>
  getRendererDeliveryDebugSnapshot: () => Promise<PtyRendererDeliveryDebugSnapshot>
  resetRendererDeliveryDebug: () => Promise<void>
  onData: (
    callback: (data: {
      id: string
      data: string
      seq?: number
      rawLength?: number
      transformed?: boolean
      background?: boolean
      droppedOutput?: boolean
      midEscape?: true | 'unknown'
    }) => void
  ) => () => void
  onReplay: (callback: (data: { id: string; data: string }) => void) => () => void
  /** Out-of-band byte-drop signal; restore the model snapshot instead of waiting on pty:data. */
  onModelRestoreNeeded: (callback: (event: PtyModelRestoreNeededEvent) => void) => () => void
  /** Hidden PTYs that printed output main dropped (throttled, batched); bytes are not included. */
  onHiddenOutputActivity: (callback: (event: { ids: string[] }) => void) => () => void
  /** Covers only PTYs whose bytes transit local main. */
  onSideEffect: (callback: (batch: TerminalSideEffectBatch) => void) => () => void
  /** Title-only replay snapshot for (re)attach; attention facts never replay. */
  getSideEffectSnapshot: (id: string) => Promise<TerminalSideEffectBatch | null>
  onExit: (
    callback: (data: {
      id: string
      code: number
      preserveRendererBinding?: boolean
      /** Which lifetime of `id` died; absent when the execution host predates the field. */
      incarnationId?: string
      hostId?: string
      /** Set only when the owning relay disowned this id; never a claim that the process died. */
      ptySourceDisowned?: true
      /** Main stopped this PTY so a new process could take its pane; the pane is not dying. */
      replacedByRestart?: true
    }) => void
  ) => () => void
  onSpawned: (callback: (data: PtySessionLifecycle) => void) => () => void
  onSerializeBufferRequest: (
    callback: (data: {
      requestId: string
      ptyId: string
      opts?: { scrollbackRows?: number }
    }) => void
  ) => () => void
  onClearBufferRequest: (callback: (data: { ptyId: string }) => void) => () => void
  onResetInputModesRequest: (callback: (data: { ptyId: string }) => void) => () => void
  sendSerializedBuffer: (
    requestId: string,
    snapshot: {
      data: string
      cols: number
      rows: number
      seq?: number
      lastTitle?: string
      kittyKeyboardFlags?: number
    } | null
  ) => void
  declarePendingPaneSerializer: (paneKey: string) => Promise<number>
  settlePaneSerializer: (paneKey: string, gen: number) => Promise<void>
  clearPendingPaneSerializer: (paneKey: string, gen: number) => Promise<void>
  reportRendererSerializerReady?: (ptyId: string) => Promise<void>
  management: PtyManagementApi
}
