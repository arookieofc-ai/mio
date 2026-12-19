import { refuseLiveInput } from '../providers/structured-agent-session-dispatch-input'
import type {
  AgentJournalMessageItem,
  AgentJournalSubmission
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionExecutionOptions } from '../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import type { AgentSessionHandoverContext } from '../host/structured-agent-session-host-types'
import type { AgentSessionDispatchOutcome } from '../providers/structured-agent-session-adapter'
import { StructuredAgentSessionInputNotAdmitted } from './structured-agent-session-input-admission'
import {
  agentSessionFailureFact,
  providerDiagnosticOf
} from '../../../../shared/agent-session/failures/agent-session-failure'
import { isAbortSignalReason } from '../../../../shared/concurrency/abort-signal-reason'
import { isAgentSessionOptionRejectedError } from '../options/structured-agent-session-option-error'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import { cancelledStructuredAgentSessionDispatch } from './structured-agent-session-cancelled-dispatch'

export async function dispatchStructuredAgentSessionSafely(
  ctx: AgentSessionHandoverContext,
  { clientMessageId, liveTurnId }: Pick<AgentJournalSubmission, 'clientMessageId' | 'liveTurnId'>,
  body: AgentJournalMessageItem,
  requestedAt: number,
  executionOptions: AgentSessionExecutionOptions | undefined,
  queued: boolean,
  isCurrent: () => boolean,
  prepare: (fence: number) => Promise<AgentJournalMessageItem>,
  signal?: AbortSignal
): Promise<AgentSessionDispatchOutcome> {
  const { admitFreshInput } = ctx
  try {
    return await ctx.adapter.dispatch({
      sessionId: ctx.sessionId,
      clientMessageId,
      ...(liveTurnId !== undefined ? { liveTurnId } : {}),
      body,
      ...(executionOptions ? { executionOptions } : {}),
      ...(signal ? { signal } : {}),
      ...(admitFreshInput
        ? {
            admitFreshInput: (enqueue, _signal, kind) => {
              const pending = admitFreshInput(enqueue, signal, prepare, kind)
              if (liveTurnId === undefined) {
                return pending
              }
              return pending.then((result) =>
                result.kind === 'acquire' ? refuseLiveInput() : result
              )
            }
          }
        : {}),
      isCurrent,
      fence: ctx.fence,
      requestedAt,
      onInputPreparation: ctx.recordRanOptions?.prepareInput,
      onExecutionSnapshot: ctx.recordRanOptions?.checkpoint
    })
  } catch (error) {
    if (error instanceof StructuredAgentSessionInputNotAdmitted) {
      throw error
    }
    if (isAbortSignalReason(signal, error)) {
      throw new StructuredAgentSessionInputNotAdmitted(
        cancelledStructuredAgentSessionDispatch(queued)
      )
    }
    if (isAgentSessionOptionRejectedError(error)) {
      return {
        state: 'rejected',
        ...agentSessionFailureWords(
          error.rejection ??
            agentSessionFailureFact('providerRejected', { detail: providerDiagnosticOf(error) }),
          { ...ctx.failureTextContext, surface: 'rejection' }
        )
      }
    }
    return { state: 'unknown', reason: error instanceof Error ? error.message : String(error) }
  }
}
