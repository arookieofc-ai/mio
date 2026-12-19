import { StructuredAgentSessionInputNotAdmitted } from '../delivery/structured-agent-session-input-admission'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import type { AgentSessionJournal } from '../../agent-session-journal/journal-store'

export function liveInputNotDelivered() {
  return {
    state: 'rejected' as const,
    ...agentSessionFailureWords(
      agentSessionFailureFact('notDelivered', { neverReachedAgent: true }),
      { surface: 'rejection' }
    )
  }
}

export function refuseLiveInput(): never {
  throw new StructuredAgentSessionInputNotAdmitted(liveInputNotDelivered())
}

// Never stored: every journal open returns an unhanded queued send to its cards.
const liveBatchTurns = new WeakMap<AgentSessionJournal, Map<string, string>>()

export function bindLiveBatchTurn(
  journal: AgentSessionJournal,
  id: string,
  turnId?: string,
  replace = false
) {
  if (turnId === undefined) {
    if (replace) {
      liveBatchTurns.delete(journal)
    }
    return
  }
  const bound = replace ? new Map<string, string>() : (liveBatchTurns.get(journal) ?? new Map())
  liveBatchTurns.set(journal, bound.set(id, turnId))
}

export function unbindLiveBatchTurn(journal: AgentSessionJournal, id: string) {
  const bound = liveBatchTurns.get(journal)
  bound?.delete(id)
  if (bound?.size === 0) {
    liveBatchTurns.delete(journal)
  }
}

/** A live batch keeps its turn until its handover starts or it is rejected; a throw keeps it queued. */
export async function withLiveBatchTurn<T, S extends { clientMessageId: string }>(
  journal: AgentSessionJournal,
  submission: S,
  run: (submission: S & { liveTurnId?: string }) => Promise<T>
): Promise<T> {
  const liveTurnId = liveBatchTurns.get(journal)?.get(submission.clientMessageId)
  const result = await run(liveTurnId === undefined ? submission : { ...submission, liveTurnId })
  unbindLiveBatchTurn(journal, submission.clientMessageId)
  return result
}

export function assertLiveInputTurn(
  expected: string | undefined,
  active: string | null | undefined
) {
  if (expected !== undefined && expected !== active) {
    refuseLiveInput()
  }
}
