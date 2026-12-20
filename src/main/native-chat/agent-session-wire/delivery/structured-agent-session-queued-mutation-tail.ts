import { isSystemMailWithdrawalCaller } from '../../agent-session-journal/writing/mail-withdrawal-caller'
import type {
  AgentSessionMutationEnvelope,
  AgentSessionMutationResult
} from '../../../../shared/agent-session/agent-session-wire'
import type {
  AgentSessionQueuedMessageDeleteResult,
  AgentSessionQueuedMessagesResumeResult
} from '../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import {
  journalRowReceiptResult,
  type MutationPlan
} from '../operations/structured-agent-session-mutation-plans'
import { mutateQueued } from './structured-agent-session-queued-mutation-runner'
import { resumeStructuredQueue } from './structured-agent-session-queued-pause'
import type { StructuredAgentSessionCaller } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'

export function deleteQueuedStructuredAgentMessage(
  context: StructuredAgentSessionMutationContext,
  caller: StructuredAgentSessionCaller,
  params: { envelope: AgentSessionMutationEnvelope; messageId: string }
): Promise<AgentSessionMutationResult<AgentSessionQueuedMessageDeleteResult>> {
  const { messageId } = params
  const plan: MutationPlan<AgentSessionQueuedMessageDeleteResult> = {
    method: 'agentSession.queuedMessageDelete',
    fields: { messageId },
    conversationWrite: true,
    commandReceipt: {
      result: () => ({ kind: 'queued-draft', messageId }),
      binding: { at: 'last', answer: { kind: 'queued-draft', messageId } },
      unwritten: (value) =>
        value.deleted
          ? null
          : {
              kind: 'no-op',
              outcome: { kind: 'queue-delete', messageId, disposition: value.disposition }
            }
    },
    run: async (ctx): Promise<{ ok: true; value: AgentSessionQueuedMessageDeleteResult }> => {
      const row = await Promise.resolve(ctx.journal.queuedMessages.get(messageId))
      if (!row) {
        return { ok: true, value: { deleted: false, messageId, disposition: 'missing' } }
      }
      if (row.state === 'dispatched') {
        return { ok: true, value: { deleted: false, messageId, disposition: 'dispatched' } }
      }
      if (row.state === 'withdrawn') {
        return { ok: true, value: { deleted: false, messageId, disposition: 'withdrawn' } }
      }
      const withdrawn = await ctx.journal.queuedMessages.withdraw(
        [messageId],
        ctx.operationReceipt,
        isSystemMailWithdrawalCaller(caller.callerKey, params.envelope.sessionId)
      )
      return withdrawn.length > 0
        ? { ok: true, value: { deleted: true, messageId } }
        : { ok: true, value: { deleted: false, messageId, disposition: 'withdrawn' } }
    },
    replay: (_ctx, _outcome, receipt) => {
      if (receipt?.kind === 'no-op' && receipt.outcome.kind === 'queue-delete') {
        return { deleted: false, messageId, disposition: receipt.outcome.disposition }
      }
      return receipt?.kind === 'queued-draft' ? { deleted: true, messageId } : null
    }
  }
  return mutateQueued(context, caller, params.envelope, plan)
}

export function resumeStructuredAgentQueue(
  context: StructuredAgentSessionMutationContext,
  caller: StructuredAgentSessionCaller,
  params: { envelope: AgentSessionMutationEnvelope }
): Promise<AgentSessionMutationResult<AgentSessionQueuedMessagesResumeResult>> {
  const plan: MutationPlan<AgentSessionQueuedMessagesResumeResult> = {
    method: 'agentSession.queuedMessagesResume',
    fields: {},
    conversationWrite: true,
    commandReceipt: {
      result: (row) => journalRowReceiptResult(row, 'tombstone'),
      binding: { at: 'last', kinds: ['tombstone'], answer: 'journal-row' },
      unwritten: () => ({ kind: 'no-op', outcome: { kind: 'queue-resume', resumed: false } })
    },
    run: async (ctx) => ({
      ok: true,
      value: {
        resumed: await resumeStructuredQueue(ctx.journal, ctx.fence, ctx.operationReceipt)
      }
    }),
    replay: () => ({ resumed: false })
  }
  return mutateQueued(context, caller, params.envelope, plan)
}
