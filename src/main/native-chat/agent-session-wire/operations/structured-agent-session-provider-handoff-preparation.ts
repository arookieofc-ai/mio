import { isProviderHandoffBoundaryIntact } from '../../../runtime/agent-session/records/agent-session-record-provider-switch'
import { readAgentSessionExecutionOptions } from '../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import type {
  AgentJournalMessageItem,
  AgentJournalSubmission
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionExecutionOptions } from '../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import type { AgentSessionHandoverContext } from '../host/structured-agent-session-host-types'
import type { AgentSessionDispatchOutcome } from '../providers/structured-agent-session-adapter'
import {
  buildStructuredAgentSessionProviderHandoffText,
  hasProviderHandoffBeenConsumed
} from './structured-agent-session-provider-handoff'

export type PreparedProviderHandoff = {
  executionOptions: AgentSessionExecutionOptions | undefined
  switchFence: number | undefined
  needsHandoff: boolean
  handoff: string | null
}

export async function prepareProviderHandoff(
  ctx: AgentSessionHandoverContext,
  submission: AgentJournalSubmission
): Promise<PreparedProviderHandoff> {
  const record = ctx.record?.()
  const switchFence = record?.providerSwitchedAtFence
  const executionOptions =
    switchFence !== undefined && submission.fence < switchFence
      ? (readAgentSessionExecutionOptions(record?.options ?? {}) ?? undefined)
      : submission.options
  const needsHandoff =
    record !== undefined && record !== null && isProviderHandoffBoundaryIntact(record)
  const consumed =
    needsHandoff && switchFence !== undefined
      ? await hasProviderHandoffBeenConsumed(
          ctx.journal,
          switchFence,
          submission.clientMessageId,
          ctx.fence
        )
      : false
  const handoff =
    needsHandoff && !consumed
      ? await buildStructuredAgentSessionProviderHandoffText(
          ctx.journal,
          submission.clientMessageId,
          ctx.fence
        )
      : null
  return { executionOptions, switchFence, needsHandoff, handoff }
}

export function withProviderHandoff(
  message: AgentJournalMessageItem,
  handoff: string | null
): AgentJournalMessageItem {
  return handoff
    ? { ...message, blocks: [{ type: 'text', text: `${handoff}\n\n` }, ...message.blocks] }
    : message
}

export function outgoingProviderHandoff(
  outgoing: () => AgentJournalMessageItem,
  handoff: string | null
): AgentJournalMessageItem {
  return withProviderHandoff(outgoing(), handoff)
}

export async function recordProviderHandoffOutcome(args: {
  ctx: AgentSessionHandoverContext
  outcome: AgentSessionDispatchOutcome
  clientMessageId: string
  queuedMessageId?: string
  executionOptions: AgentSessionExecutionOptions | undefined
  needsHandoff: boolean
  switchFence: number | undefined
}): Promise<void> {
  await args.ctx.recordRanOptions?.({
    clientMessageId: args.clientMessageId,
    queuedMessageId: args.queuedMessageId,
    message: args.executionOptions,
    executed:
      args.outcome.state === 'accepted' || args.outcome.state === 'admitted'
        ? args.outcome.ranOptions
        : undefined
  })
  if (args.needsHandoff && args.outcome.state === 'accepted') {
    await args.ctx.clearProviderHandoff?.(args.switchFence ?? null)
  }
}
