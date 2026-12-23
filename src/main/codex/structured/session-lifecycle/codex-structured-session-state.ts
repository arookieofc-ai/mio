import type { CodexProviderInvocationDeps } from './codex-provider-session-rename'
import type { DirectSshAgent } from '../../../ssh/direct/direct-ssh-agent'
import { createLocalBashSession } from '../prompts/codex-local-bash'
import type { CodexAppliedSettings } from '../catalog/codex-structured-applied-settings'
import type { StructuredAgentSessionChildWorkProducer } from '../../../native-chat/agent-session-wire/observations/structured-agent-session-subagent-rows'
import type { StructuredAgentSessionLogger } from '../../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import type { StructuredAgentSessionAtRestCommands } from '../../../native-chat/agent-session-wire/options/structured-agent-session-at-rest-commands'
import type { AgentSessionAccountKind } from '../../../../shared/agent-session/failures/agent-session-availability'
import type { AgentJournalAnsweredTurnIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalItemIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import { randomUUID } from 'node:crypto'
import type { AgentJournalDispatchRejection } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import type { openCodexAppServerConnection } from '../../app-server/codex-app-server-connection'
import type { CodexAcquisitionWindow } from '../acquisition/codex-structured-acquisition-window'
import type { CodexBotLaunchOptions } from '../launch/codex-bot-launch-options'
import type { CodexLaunchedCli } from '../launch/codex-launched-cli-freshness'
import {
  createCodexTurnOpenWaits,
  type CodexTurnOpenWaits
} from '../turns/codex-structured-turn-open-wait'
import type { CodexDispatchEchoes } from '../turns/codex-structured-dispatch-echo'
import type { AgentChildWorkEvidence } from '../../../../shared/agent-status/child-work/agent-status-child-work-evidence'
import type { CodexBackgroundTaskTracker } from '../background-work/codex-background-task-tracker'
import type { CodexSkillReport } from '../catalog/codex-structured-skill-report'
import type { CodexJournalTranslator } from '../journal/codex-structured-journal-contracts'
import type { StructuredAgentSessionLifecycleEvent } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { CodexStructuredPermissionPolicy } from '../../../../shared/agent-launch/permissions/codex-permission-policy'
import type { StructuredLaunchRequest } from '../../../runtime/agent-session/launch/structured-agent-launch-composition'
import type { AgentModelCatalogStore } from '../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import type { CodexSessionCatalogAccess } from '../catalog/codex-session-catalog-access'
import type { NativeChatVisualsLaunch } from '../../../native-chat/conversation-files/native-chat-visuals-delivery'
import type { AgentChatPermissionChoice } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { CodexSandboxPolicy } from '../launch/codex-structured-sandbox-policy'
import type { StructuredAgentSessionEventSink } from '../../../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'

export type CodexStructuredLaunch = CodexBotLaunchOptions & {
  prefixArgs?: readonly string[]
  command: string
  args: string[]
  cwd: string
  codexHome: string | null
  verifyAccount?: (path: string | null) => Promise<void>
  resumeThreadId: string | null
  /** Replace an unsaved thread created by this session; never supersede a proven resume. */
  supersedeIfUnsaved?: boolean
  directSsh?: boolean
  remoteAgent?: DirectSshAgent
  permissionPolicy?: CodexStructuredPermissionPolicy
  /** Open on the chosen model to avoid a first-turn switch. */
  model?: string
  /** Sealed child environment; envToDelete removes inherited keys. */
  env?: Record<string, string>
  envToDelete?: readonly string[]
  /** Command values that must survive the user's shell environment policy. */
  commandEnv?: Record<string, string>
  visuals?: NativeChatVisualsLaunch
  /** What this launch's `codex --version` reported, when it could be read. */
  codexVersion?: string
  /** Launched through the user's Command setting rather than the stock CLI. */
  customCommand?: boolean
  /** Carries grants that end with this app (a bot's tool-relay token), so it can't outlive it. */
  appBoundGrants?: true
  /** Thread should open with Codex async compaction enabled. */
  backgroundCompaction?: true
}

/** Boundaries retain host receipt time through buffering and retries. */
export const CODEX_RECEIPT_TIMED_METHODS: ReadonlySet<string> = new Set([
  'turn/started',
  'turn/completed',
  'item/started',
  'item/completed'
])

export type CodexStructuredSessionEvent =
  | {
      type: 'notification'
      sessionId: string
      threadId: string
      method: string
      params: unknown
      /** Original host receipt time for CODEX_RECEIPT_TIMED_METHODS boundaries. */
      observedAt?: number
      /** Highest dispatch sequence armed when this turn-start was first received. */
      dispatchSequenceAtReceipt?: number
    }
  | { type: 'server-request'; sessionId: string; threadId: string; method: string; params: unknown }
  | { type: 'provider-frame'; sessionId: string; threadId: string; kind: string; payload: unknown }
  | {
      type: 'prompt'
      sessionId: string
      threadId: string
      method: string
      params: unknown
      codexItemId: string
      promptKey: string
    }
  | StructuredAgentSessionLifecycleEvent
  /** Translator-only compatibility for callers that do not participate in host recovery. */
  | { type: 'ended'; sessionId: string; reason: string; observedAt?: number }

export type CodexStructuredSessionAdapterDeps = {
  providerInvocation?: CodexProviderInvocationDeps
  resolveAccountKind?: (home: string) => AgentSessionAccountKind | undefined
  atRestCommands?: StructuredAgentSessionAtRestCommands
  resolveLaunch: (input: StructuredLaunchRequest) => Promise<CodexStructuredLaunch>
  onEvent?: (event: CodexStructuredSessionEvent) => void
  logger?: StructuredAgentSessionLogger
  /** Delivered after journal admission; producer is the reporting child's sink. */
  onChildWorkEvidence?: (
    sessionId: string,
    evidence: AgentChildWorkEvidence[],
    producer?: StructuredAgentSessionChildWorkProducer
  ) => void
  /** The provider's exact receipt or explicit refusal for a send admitted earlier. */
  onDispatchSettledLate?: (
    input: { sessionId: string; clientMessageId: string } & (
      | {
          providerIdentity: AgentJournalItemIdentity
          /** The running turn it joined, which another send opened. */
          answeredInTurn?: AgentJournalAnsweredTurnIdentity
        }
      | ({
          state: 'rejected'
          answeredInTurn?: AgentJournalAnsweredTurnIdentity
        } & AgentJournalDispatchRejection)
    )
  ) => void | Promise<void>
  /** The sends Codex holds (`CodexDispatchEchoes.heldSends`) changed with no journal row. */
  onHeldSendsChanged?: (input: { sessionId: string }) => void
  openConnection?: typeof openCodexAppServerConnection
  /** Read per start: true leases a thread on a shared, capped app-server. */
  sharedServers?: () => boolean
  readProcessStartTime?: (pid: number) => Promise<number | null>
  mintLinkId?: () => string
  mintAcquisitionGeneration?: () => string
  now?: () => number
  requestTimeoutMs?: number
  /** Host model catalog; sessions write their listings through and read back. */
  modelCatalog?: AgentModelCatalogStore
  readModelCatalog?: (
    sessionId: string,
    verifiedOnly?: boolean
  ) => ReturnType<AgentModelCatalogStore['get']>
  demandModelCatalog?: (sessionId: string, legacy?: boolean) => Promise<unknown>
  /** The host's Suggested prompts setting; off means no `thread/sample` requests. */
  promptSuggestions?: () => boolean
  /** The host's Background compaction setting; changes retire an idle thread before the next turn. */
  backgroundCompaction?: () => boolean
}

export type CodexSession = Pick<CodexBotLaunchOptions, 'readOnly' | 'ephemeral'> & {
  localShell?: { authorize: () => void; calls: Map<string, AbortController> }
  events?: StructuredAgentSessionEventSink
  account?: AgentSessionAccountKind
  /** CODEX_HOME this app-server launched under. */
  codexHome?: string | null
  /** CLI binary/version identity captured at launch for upgrade detection. */
  launchedCli?: CodexLaunchedCli
  /** Whether this thread was opened with async compaction; absent on reattached kept threads. */
  backgroundCompactionApplied?: boolean
  connection: CodexAppServerConnection
  ended: boolean
  /** First observed child exit survives rejected settlement admission. */
  exitObservedAt?: number
  /** Preserve the initiating close's cause and reason through later exit reports. */
  mioClose?: { requested: boolean; reason: Error }
  fence: number
  acquisitionGeneration: string
  threadId: string
  historyMode?: 'legacy' | 'paginated'
  /** Provider facts from this acquisition, not another copy of the chat's selected mode. */
  permissions?: {
    acquiredMode: AgentChatPermissionChoice
    appliedMode?: AgentChatPermissionChoice
    acquiredSandbox?: CodexSandboxPolicy
    launchSandboxIntact: boolean
    cwd: string
    visualsFolder?: string
    preparedMode?: AgentChatPermissionChoice
    preparedAuto?: CodexSandboxPolicy
  }
  /** Wire-observed open primary turns; rewind and untargeted Stop use these before journal admission. */
  activeTurnIds?: Set<string>
  /** Interrupt-acknowledged turns cannot accept steers while awaiting turn/completed. */
  abortedTurnIds?: Set<string>
  turnOpenWaits: CodexTurnOpenWaits
  dispatchPending?: boolean
  prompts: CodexAcquisitionWindow['prompts']
  options: Map<string, string>
  /** Startup reports and accepted fresh-turn policies describe this child, never saved intent. */
  reportedOptions: {
    reportedPermissionMode?: string | null
    model?: string
    effort?: string
    serviceTier?: string | null
    serviceTierKnown?: true
  }
  /** The configured personality and tier a reset returns to, read before the first override. */
  nativeDefaults?: { personality?: string; serviceTier?: string }
  /** Acquisition facts overlaid by controls actually sent, independently of reports or saved picks. */
  appliedTurnOptions?: Readonly<Record<string, string>>
  /** Saved/start input choices before protocol shaping; later catalogs cannot change eligibility. */
  appliedTurnInputOptions?: Readonly<Record<string, string>>
  appliedSettings?: CodexAppliedSettings
  /** Optional for adapters without a host catalog store. */
  catalogAccess?: CodexSessionCatalogAccess
  dispatchEchoes: CodexDispatchEchoes
  translator: CodexJournalTranslator | null
  /** Ephemeral compatibility roster; durable child records own runtime state. */
  backgroundTasks: CodexBackgroundTaskTracker
  skillReport?: CodexSkillReport
  unbindReadingControl?: () => void
  /** Terminates this exact child as an unexpected death and enters host recovery. */
  forceCloseUnexpected?: (reason: Error) => Promise<boolean>
}

export function mintCodexAcquisitionGeneration(deps: CodexStructuredSessionAdapterDeps): string {
  return deps.mintAcquisitionGeneration?.() ?? randomUUID()
}

export function codexSessionLifecycle(
  fence: number,
  acquisitionGeneration: string,
  agent?: DirectSshAgent
): Pick<
  CodexSession,
  'ended' | 'fence' | 'acquisitionGeneration' | 'turnOpenWaits' | 'localShell'
> {
  return {
    ...createLocalBashSession(agent),
    ended: false,
    fence,
    acquisitionGeneration,
    turnOpenWaits: createCodexTurnOpenWaits()
  }
}

export function assertCodexConnectionOpen(
  connection: Pick<CodexAppServerConnection, 'closed'>,
  sessionId: string
): void {
  if (connection.closed) {
    throw new Error(`codex app-server for session ${sessionId} exited while being acquired`)
  }
}

export function requireLiveCodexSession(
  sessions: Map<string, CodexSession>,
  sessionId: string
): CodexSession {
  const session = sessions.get(sessionId)
  if (!session || session.ended) {
    throw new Error(`no live codex app-server for session ${sessionId}`)
  }
  return session
}

export {
  CodexAcquisitionRegistry,
  createCodexAcquisitionAttempt,
  type CodexAcquisitionAttempt
} from '../acquisition/codex-structured-acquisition-registry'
export { cancelCodexAcquisitionAttempt } from '../acquisition/codex-structured-acquisition-lifecycle'
