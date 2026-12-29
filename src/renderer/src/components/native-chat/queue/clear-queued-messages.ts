import { useCallback } from 'react'
import { mapSettledWithConcurrency } from '../../../../../shared/concurrency/map-with-concurrency'
import { toast } from 'sonner'
import type { AgentSessionQueuedMessageDeleteResult } from '../../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import type {
  AdmitStructuredAgentSessionAction,
  CaptureStructuredAgentSessionPresentation
} from '../session/structured/writes/use-structured-agent-session-mutate'

const CLEAR_DELETE_CONCURRENCY = 8

export function useClearQueuedMessages(args: {
  held: { readonly current: readonly QueuedMessageCard[] }
  clearCapable: boolean
  capturePresentation: CaptureStructuredAgentSessionPresentation
  admit: AdmitStructuredAgentSessionAction
  run: (
    keys: readonly string[],
    pending: 'clear',
    action: () => Promise<boolean>
  ) => Promise<boolean>
  alreadySentNotice: () => void
}): () => Promise<boolean> {
  return useCallback(async () => {
    const messageIds = args.held.current
      .filter((card) => card.hold !== 'sending')
      .map((card) => card.messageId)
    if (!args.clearCapable || messageIds.length === 0) {
      return false
    }
    const isCurrent = args.capturePresentation()
    return args.run(['\u0000queue', ...messageIds], 'clear', async () => {
      const action = args.admit()
      if (!action) {
        return false
      }
      const results = await mapSettledWithConcurrency(
        messageIds,
        CLEAR_DELETE_CONCURRENCY,
        (messageId) =>
          action.write<AgentSessionQueuedMessageDeleteResult>(
            'agentSession.queuedMessageDelete',
            'agentSession.queuedMessageDelete',
            { messageId }
          )
      )
      const dispatched = results.some(
        (result) =>
          result.status === 'fulfilled' &&
          result.value.kind === 'done' &&
          !result.value.value.deleted &&
          result.value.value.disposition === 'dispatched'
      )
      const failure = results.find(
        (result) => result.status === 'fulfilled' && result.value.kind === 'not-done'
      )
      if (isCurrent() && failure?.status === 'fulfilled' && failure.value.kind === 'not-done') {
        toast.error(failure.value.notice)
      }
      if (isCurrent() && dispatched) {
        args.alreadySentNotice()
      }
      return (
        !dispatched &&
        results.every((result) => result.status === 'fulfilled' && result.value.kind === 'done')
      )
    })
  }, [args])
}
