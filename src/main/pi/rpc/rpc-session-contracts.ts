import type {
  StructuredAgentSessionLifecycleEvent,
  AgentSessionDispatchOutcome
} from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { StructuredAgentSessionLogger } from '../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import type {
  JsonlRpcAgentConnection,
  JsonlRpcAgentConnectionOptions
} from '../../jsonl-rpc/agent-connection'
import type { JsonlRpcRecord } from '../../jsonl-rpc/peer'
import type { JsonlRpcRequestOptions } from '../../jsonl-rpc/peer-oversized-record'
import type { JsonlRpcTimelineLane } from '../../jsonl-rpc/timeline-lane'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import type { PiHistoryCaptureDeps } from './history/rpc-history-capture'
import type { PiRpcModel } from './options/rpc-model-schema'
import type { PiRpcState } from './rpc-protocol'
import type { AgentChildWorkEvidence } from '../../../shared/agent-status/child-work/agent-status-child-work-evidence'
import type { StructuredAgentSessionChildWorkProducer } from '../../native-chat/agent-session-wire/observations/structured-agent-session-subagent-rows'

export type PiRpcTurnDeps = {
  lane: JsonlRpcTimelineLane
  generation: string
  send: (frame: JsonlRpcRecord) => Promise<void>
  request: (
    command: string,
    params?: Record<string, unknown>,
    options?: JsonlRpcRequestOptions
  ) => Promise<unknown>
  settled: (id: string, outcome: AgentSessionDispatchOutcome) => void
  /** Pi took this send, before it opens a turn for it; while one runs, it steers it into that turn.
   *  `opener`: the send that starts a run from idle, which joined no turn. */
  accepting?: (id: string, opener: boolean) => void
  idle: () => void
  claimHistory?: () => void
  showsIdleRow: () => boolean
  failed: (error: Error) => void
  diagnostic?: (error: unknown) => void
  prepareStateObservation?: () => (state: PiRpcState) => void
  onModelInForce?: (model: PiRpcModel | undefined) => void
  onStateObserved?: (state: PiRpcState) => void
  onUsageObserved?: (usedTokens: number, activeTurnId: string | undefined) => void
  onCompactionStart?: () => void
  onCompactionEnd?: () => void
  onInterrupt?: () => void
}

export type PiRpcConnection = Pick<
  JsonlRpcAgentConnection,
  | 'request'
  | 'send'
  | 'close'
  | 'pauseReading'
  | 'resumeReading'
  | 'pid'
  | 'closed'
  | 'rootVerdict'
  | 'processless'
  | 'spawnAbsence'
  | 'lastCloseResult'
  | 'onExit'
> &
  Partial<Pick<JsonlRpcAgentConnection, 'spawned' | 'outcomeLost'>>
export type PiRpcSessionDeps = PiHistoryCaptureDeps & {
  openConnection?: (
    launch: ProviderProcessLaunch,
    handlers: JsonlRpcAgentConnectionOptions
  ) => PiRpcConnection
  onLifecycle: (event: StructuredAgentSessionLifecycleEvent) => void
  onSettled: (input: {
    sessionId: string
    clientMessageId: string
    fence: number
    outcome: AgentSessionDispatchOutcome
  }) => void
  onChildWorkEvidence?: (
    sessionId: string,
    evidence: AgentChildWorkEvidence[],
    producer?: StructuredAgentSessionChildWorkProducer
  ) => void
  backgroundCompaction?: () => boolean
  copyUnsupportedModels?: Set<string>
  logger: StructuredAgentSessionLogger
}
