// Commit action receipts with effects so lost replies replay without ledger admission.
// Published cards own rendered text; mutation answers carry none.

import { contextStructuredAgentSessionCurrentWork } from '../observations/structured-agent-session-current-work'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { StructuredAgentSessionCaller } from '../host/structured-agent-session-host-types'
import type {
  AgentSessionMutationEnvelope,
  AgentSessionMutationResult,
  AgentSessionQueuedSendReceipt,
  AgentSessionSendResult
} from '../../../../shared/agent-session/agent-session-wire'
import type { QueuedMessageRow } from '../../agent-session-journal/queued-messages/queued-message-table'
import {
  QueuedMessageNotConsumableError,
  QueuedMessageNotOwedError
} from '../../agent-session-journal/queued-messages/queued-message-consume-error'
import type { MutationPlan } from '../operations/structured-agent-session-mutation-plans'
import { journalRowReceiptResult } from '../operations/structured-agent-session-mutation-plans'
import type { CommandReceiptResult } from '../../agent-session-journal/writing/command-receipt-schema'
import {
  canSteerStructuredQueuedMessage,
  structuredQueueHold
} from './structured-agent-session-queued-gate'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import {
  queuedCardMatchesAgent,
  queuedCardTurnOptions
} from '../../../../shared/agent-session/view/structured-agent-session-queue-batch'
import { readAgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { QUEUE_BATCH_BLOCK_COPY } from '../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import { admitQueuedMessage } from './structured-agent-session-queued-mail'
import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import { mutateQueued } from './structured-agent-session-queued-mutation-runner'
import {
  codexChoicesDifferFromOpeningSends,
  codexSteerNeedsNewTurn
} from '../options/structured-agent-session-message-options'
export { mutateQueued } from './structured-agent-session-queued-mutation-runner'
export {
  deleteQueuedStructuredAgentMessage,
  resumeStructuredAgentQueue
} from './structured-agent-session-queued-mutation-tail'
import { structuredAgentSessionSendBlock } from '../operations/structured-agent-session-send-preparation'
import type {
  AgentSessionTurnContext,
  TurnOutcome
} from '../operations/structured-agent-session-turns'

function invalid(message: string): {
  ok: false
  refusal: { code: 'agent_session_operation_invalid'; message: string }
} {
  return { ok: false, refusal: { code: 'agent_session_operation_invalid', message } }
}

function queuedReceipt(card: QueuedMessageRow): AgentSessionQueuedSendReceipt {
  return { messageId: card.messageId, position: card.position, state: card.state }
}

async function submissionFor(
  ctx: AgentSessionTurnContext,
  clientMessageId: string
): Promise<AgentJournalSubmission | undefined> {
  return ctx.journal.reads.submission(clientMessageId)
}

function submissionRowReceipt(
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

/** Retrying a returned message follows the newly selected model and its matching effort. */
function queuedSendOptions(row: QueuedMessageRow, session?: Readonly<Record<string, string>>) {
  const base = queuedCardTurnOptions(row)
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

/** Override FIFO/hold/working policy only, never send/prompt safety gates; link via queuedMessageId. */
export function sendQueuedStructuredAgentMessage(
  context: StructuredAgentSessionMutationContext,
  caller: StructuredAgentSessionCaller,
  params: { envelope: AgentSessionMutationEnvelope; messageId: string }
): Promise<AgentSessionMutationResult<AgentSessionSendResult>> {
  const { messageId } = params
  const operationId = params.envelope.clientOperationId
  const plan: MutationPlan<AgentSessionSendResult> = {
    method: 'agentSession.queuedMessageSend',
    fields: { messageId },
    conversationWrite: true,
    commandReceipt: {
      result: (row) => journalRowReceiptResult(row, 'submission'),
      binding: { at: 'last', kinds: ['submission'], answer: 'journal-row' },
      unwritten: (value, ctx) =>
        'queued' in value
          ? { kind: 'queued-draft', messageId }
          : submissionRowReceipt(ctx, value.submission)
    },
    run: async (ctx): Promise<TurnOutcome<AgentSessionSendResult>> => {
      // Send-now overrides working/FIFO/stored holds, preserving stronger gates.
      const record = context.deps.store.getRecord(ctx.sessionId)
      const work = await contextStructuredAgentSessionCurrentWork(ctx)
      const hold = structuredQueueHold({ record, work })
      if (hold === 'blocked') {
        return structuredAgentSessionSendBlock(record) ?? invalid('This conversation cannot send.')
      }
      if (hold === 'prompt') {
        return invalid('Answer the pending request before sending this message.')
      }
      const row = await Promise.resolve(ctx.journal.queuedMessages.get(messageId))
      if (!row) {
        return invalid('No queued message by that id.')
      }
      if (row.state === 'withdrawn') {
        return invalid('This queued message was withdrawn.')
      }
      if (row.state === 'dispatched') {
        const submission =
          row.consumedAs === null ? undefined : await submissionFor(ctx, row.consumedAs)
        return submission
          ? { ok: true, value: { clientMessageId: submission.clientMessageId, submission } }
          : invalid('This queued message was already sent.')
      }
      if (
        !record ||
        caller.readsAgent?.(record.provider) === false ||
        !queuedCardMatchesAgent(row, record.provider)
      ) {
        return invalid(QUEUE_BATCH_BLOCK_COPY.settings)
      }
      const options = queuedSendOptions(row, record.options)
      // Commands cannot steer; enforce idle-only Send even for older clients.
      if (row.body.command && work.working()) {
        return invalid("A command can't be sent while the agent is working.")
      }
      // Work that can't take input yet (starting, stopping) gets the card as a steer: the queue
      // hands it over once it can, or as the next message after this turn.
      if (
        (work.activeTurnId() !== null || work.queueState().owedEnteredSubmissions.length > 0) &&
        !canSteerStructuredQueuedMessage(
          {
            record,
            work,
            child: context.sessions.get(ctx.sessionId)?.child,
            stopping: await context.readStopping(ctx.sessionId),
            adapter: context.deps.adapter
          },
          { ...row, options }
        )
      ) {
        if (row.state === 'returned') {
          return invalid(QUEUE_BATCH_BLOCK_COPY.working)
        }
        if (
          await codexSteerNeedsNewTurn(
            record,
            options,
            context.sessions.get(ctx.sessionId)?.child,
            async () => work,
            context.deps.adapter
          )
        ) {
          // Release any hold so the drain sends it after the turn; reuse Send all's translated words.
          await ctx.journal.queuedMessages.steerWhenReady(messageId, true)
          return invalid(QUEUE_BATCH_BLOCK_COPY.settings)
        }
        const card = (await ctx.journal.queuedMessages.steerWhenReady(messageId)) ?? row
        return { ok: true, value: { clientMessageId: operationId, queued: queuedReceipt(card) } }
      }
      // A card choosing other settings than an opening turn's waits for the drain; a Retry can't wait.
      if (
        row.state !== 'returned' &&
        record.provider === 'codex' &&
        work.activeTurnId() === null &&
        codexChoicesDifferFromOpeningSends(
          record,
          options,
          work.queueState().owedSendingSubmissions
        )
      ) {
        const card = (await ctx.journal.queuedMessages.steerWhenReady(messageId)) ?? row
        return { ok: true, value: { clientMessageId: operationId, queued: queuedReceipt(card) } }
      }
      const submissionId = operationId
      try {
        const owed = admitQueuedMessage(context.deps, ctx.sessionId, messageId, row.body)
        await ctx.journal.appendSubmission(
          {
            clientMessageId: submissionId,
            // Personal handoffs return as cards on close/restart.
            origin: 'client',
            payloadFingerprint: row.fingerprint,
            body: row.body,
            ...(options ? { options } : {}),
            fence: ctx.fence,
            handoverRecorded: true
          },
          { messageId, expect: row.state, ...(owed && { owed }) },
          ctx.operationReceipt
        )
      } catch (error) {
        if (error instanceof QueuedMessageNotConsumableError) {
          return invalid('The queued message changed underneath this Send; try again.')
        }
        // Typed reasons, so desktop and phone say what happened: one notice, never this prose.
        if (error instanceof QueuedMessageNotOwedError) {
          if (error.owed === 'unavailable') {
            return {
              ok: false,
              // Not only after a restart, so never the restart's words: refused before admission, so
              // the same Send can be pressed again once the mailbox answers.
              refusal: refuse(
                'execution_owner_reconciling',
                { reason: 'mailOwnerUnconfirmed' },
                "Mio can't confirm this queued mail is still owed to this chat."
              )
            }
          }
          await ctx.journal.queuedMessages.withdraw([messageId], undefined, true)
          return {
            ok: false,
            refusal: refuse(
              'agent_session_operation_invalid',
              { reason: 'continuationSuperseded' },
              'This message no longer applies to this chat, so it was removed.'
            )
          }
        }
        throw error
      }
      const submission = await ctx.journal.reads.submission(submissionId)
      if (!submission) {
        throw new Error('agent_session_submission_lost')
      }
      return { ok: true, value: { clientMessageId: submissionId, submission } }
    },
    // Replay the receipt’s original handoff, never the card’s newer handoff.
    replay: async (ctx, _outcome, receipt) => {
      if (receipt?.kind === 'queued-draft') {
        const card = await Promise.resolve(ctx.journal.queuedMessages.get(messageId))
        const handedOff = card?.consumedAs
          ? await ctx.journal.reads.submission(card.consumedAs)
          : undefined
        if (handedOff) {
          return { clientMessageId: handedOff.clientMessageId, submission: handedOff }
        }
        return card ? { clientMessageId: operationId, queued: queuedReceipt(card) } : null
      }
      const submission =
        receipt?.kind === 'journal-row' && receipt.epoch === ctx.journal.cursor().epoch
          ? (await ctx.journal.reads.input({ kind: 'submission-at', sequence: receipt.sequence }))
              .submission
          : undefined
      return submission?.queuedMessageId === messageId
        ? { clientMessageId: submission.clientMessageId, submission }
        : null
    }
  }
  return mutateQueued(context, caller, params.envelope, plan)
}
