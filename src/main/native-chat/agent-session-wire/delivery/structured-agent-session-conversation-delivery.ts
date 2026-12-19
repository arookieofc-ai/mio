import type { SqlAgentSessionJournal as AgentSessionJournal } from '../../agent-session-journal/journal-sql-store'
import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
import type { StructuredAgentSessionDeliveryLoop } from './structured-agent-session-delivery-loop'
import type {
  OpenedStructuredAgentSessionConversation,
  StructuredAgentSessionConversationOpenOptions
} from '../host/structured-agent-session-conversation-open'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionStopEnding } from '../termination/structured-agent-session-host-stop-event'

export type StructuredAgentSessionConversationDelivery = {
  loop: StructuredAgentSessionDeliveryLoop
  closed: (sessionId: string) => void
  open: (
    sessionId: string,
    options?: StructuredAgentSessionConversationOpenOptions
  ) => Promise<StructuredAgentSessionHostSession | null>
  afterCommit: (sessionId: string, journal: AgentSessionJournal) => void
  afterSettleEdge: (sessionId: string, journal: AgentSessionJournal) => void
  dispose: () => void
  hasPendingWake: (sessionId: string) => boolean
  offAccount: (sessionId: string, committed: () => boolean) => Promise<void>
  adoptOpened: (
    sessionId: string,
    opened: OpenedStructuredAgentSessionConversation
  ) => Promise<void>
}

export type StructuredAgentSessionConversationStopper = (
  sessionId: string,
  ending: StructuredAgentSessionStopEnding
) => Promise<void>

export type StructuredAgentSessionConversationClientDelivery = Pick<
  StructuredAgentSessionClientDelivery,
  | 'subscribers'
  | 'publishRestored'
  | 'readChildWork'
  | 'childWorkOpen'
  | 'readStopping'
  | 'publishStatus'
  | 'publishStatusAndSettlement'
  | 'publishGenerationEnded'
>
