import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../journal/agent-session-journal-types'
import { dispatchWasWithdrawn } from '../requests/structured-agent-session-dispatch-rejection'

export function appendedOutsideTurnAnchors(
  previous: readonly AgentJournalRenderItem[],
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[]
): boolean {
  if (items.length <= previous.length) {
    return false
  }
  for (let index = previous.length; index < items.length; index++) {
    const { body } = items[index]!
    if (body.kind !== 'tool-call' && !(body.kind === 'message' && body.role !== 'user')) {
      return false
    }
  }
  if (
    submissions.some((entry) => entry.dispatchState === 'pending' || dispatchWasWithdrawn(entry))
  ) {
    return false
  }
  for (let index = 0; index < previous.length; index++) {
    if (items[index] !== previous[index]) {
      return false
    }
  }
  return true
}
