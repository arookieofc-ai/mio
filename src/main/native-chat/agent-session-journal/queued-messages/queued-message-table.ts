import type { UnreadAgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import type { AgentJournalCursor } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { QUEUED_MESSAGE_PAUSED_SEND_FAILED } from '../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import type { AgentSessionExecutionOptions } from '../../../../shared/agent-session/options/protocol/agent-session-execution-options'
// Derive cards from journal rows; read the legacy table only for import. Handoff outcomes return
// refusals, requeue proven non-delivery, and spend uncertain or accepted sends.

export type QueuedMessageState = 'waiting' | 'dispatched' | 'returned' | 'withdrawn'

/** Per-card conversion hold; unknown reasons remain held, retired reasons derive from queue pauses. */
export type QueuedMessageHoldReason = typeof QUEUED_MESSAGE_PAUSED_SEND_FAILED

/** Edited legacy uncertain deliveries require explicit Send; publish as a plain hold. */
export const QUEUED_MESSAGE_HELD_DELIVERY_UNCONFIRMED = 'delivery_unconfirmed'

/** Only waiting/returned cards count toward Stop, clear, editing and published bounds. */
export function isUnsettledQueuedMessage(row: Pick<QueuedMessageRow, 'state'>): boolean {
  return row.state === 'waiting' || row.state === 'returned'
}

export type QueuedMessageRow = {
  messageId: string
  position: number
  body: AgentJournalMessageItem
  /** Derived from body; never stored. */
  fingerprint: string
  state: QueuedMessageState
  /** Unknown non-null reasons remain plain holds. */
  holdReason: string | null
  returnedReason: string | null
  returnedRejection: UnreadAgentSessionFailureFact | null
  /** Host-only handoff link; clear on proven withdrawal, retain on return. Clients use queuedMessageId. */
  consumedAs: string | null
  recovers?: string
  /** Where the journal stood when it was queued: a Stop's pause holds only cards queued before
   *  it. Null on cards from builds before it was recorded, which read as queued before any Stop. */
  queuedAt: AgentJournalCursor | null
  options?: AgentSessionExecutionOptions
  optionsAgent?: string
  targetSelection?: {
    agent: string
    options?: AgentSessionExecutionOptions
    permissionMode?: string
  }
  deliveryMode?: 'queue' | 'steer'
  /** Absent only on rows admitted before the single-list format. */
  unattended?: boolean
}

/** Legacy cards predate provider switching. Never send their choices to a different provider. */
export function queuedCardTurnOptions(
  card: Pick<QueuedMessageRow, 'options' | 'optionsAgent' | 'targetSelection'>,
  chat: { provider?: string; providerSwitchedAtFence?: number } | null
): AgentSessionExecutionOptions | undefined {
  if (card.targetSelection !== undefined) {
    if (
      card.targetSelection.agent !== chat?.provider ||
      card.targetSelection.permissionMode !== undefined
    ) {
      return undefined
    }
    return card.targetSelection.options
  }
  if (card.optionsAgent !== undefined) {
    return chat?.provider === card.optionsAgent ? card.options : undefined
  }
  return chat?.providerSwitchedAtFence === undefined ? card.options : undefined
}
