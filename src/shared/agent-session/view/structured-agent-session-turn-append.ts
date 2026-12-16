import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../journal/agent-session-journal-types'
import { dispatchWasWithdrawn } from '../requests/structured-agent-session-dispatch-rejection'
import { hasUnchangedPrefix } from './revised-in-place-lists'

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
  return hasUnchangedPrefix(items, previous)
}
