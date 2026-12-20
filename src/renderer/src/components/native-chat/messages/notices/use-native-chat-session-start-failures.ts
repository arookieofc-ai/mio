import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { dispatchWasWithdrawn } from '../../../../../../shared/agent-session/requests/structured-agent-session-dispatch-rejection'
import { useStructuredAgentSessionStartFailureFacts } from './use-structured-agent-session-start-failure-facts'

export function useNativeChatSessionStartFailures(args: {
  journalItems: readonly AgentJournalRenderItem[]
  submissions: readonly AgentJournalSubmission[]
  agent: string
  hasReturnedQueuedMessages: boolean
}) {
  const needsFailureFacts =
    args.hasReturnedQueuedMessages ||
    args.submissions.some(
      (submission) => submission.dispatchState === 'rejected' && !dispatchWasWithdrawn(submission)
    )

  return useStructuredAgentSessionStartFailureFacts(
    args.journalItems,
    needsFailureFacts || args.agent === 'claude',
    args.submissions
  )
}
