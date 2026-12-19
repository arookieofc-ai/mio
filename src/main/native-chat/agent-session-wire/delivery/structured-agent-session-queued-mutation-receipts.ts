import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionQueuedSendReceipt } from '../../../../shared/agent-session/agent-session-wire'
import type { QueuedMessageRow } from '../../agent-session-journal/queued-messages/queued-message-table'
import type { CommandReceiptResult } from '../../agent-session-journal/writing/command-receipt-schema'
import type { AgentSessionTurnContext } from '../operations/structured-agent-session-turns'
import { readAgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { queuedCardTurnOptions } from '../../agent-session-journal/queued-messages/queued-message-table'

export function invalid(message: string): {
  ok: false
  refusal: { code: 'agent_session_operation_invalid'; message: string }
} {
  return { ok: false, refusal: { code: 'agent_session_operation_invalid', message } }
}

export function queuedReceipt(card: QueuedMessageRow): AgentSessionQueuedSendReceipt {
  return { messageId: card.messageId, position: card.position, state: card.state }
}

export async function submissionFor(
  ctx: AgentSessionTurnContext,
  clientMessageId: string
): Promise<AgentJournalSubmission | undefined> {
  return ctx.journal.reads.submission(clientMessageId)
}

export function submissionRowReceipt(
  ctx: AgentSessionTurnContext,
  submission: AgentJournalSubmission | undefined
): CommandReceiptResult {
  if (submission?.submittedSequence === undefined) {
    throw new Error('an acknowledged hand-off requires its submission row')
  }
  return {
    kind: 'journal-row',
    epoch: ctx.journal.cursor().epoch,
    sequence: submission.submittedSequence
  }
}

export function queuedSendOptions(
  row: QueuedMessageRow,
  session?: Readonly<Record<string, string>>,
  chat?: { provider?: string; providerSwitchedAtFence?: number }
) {
  const base = queuedCardTurnOptions(row, chat ?? null)
  if (
    row.state !== 'returned' ||
    (!session?.model &&
      readAgentSessionFailureFact(row.returnedRejection)?.kind !== 'modelUnavailable')
  ) {
    return base
  }
  const { model: _model, effort: _effort, ...rest } = base ?? {}
  const options = {
    ...rest,
    ...(session?.model ? { model: session.model } : {}),
    ...(session?.effort ? { effort: session.effort } : {})
  }
  return Object.keys(options).length > 0 ? options : undefined
}
