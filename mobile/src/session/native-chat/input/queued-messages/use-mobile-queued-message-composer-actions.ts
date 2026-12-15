import { mapSettledWithConcurrency } from '../../../../../../src/shared/concurrency/map-with-concurrency'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type {
  AgentSessionQueuedMessage,
  AgentSessionQueuedMessageDeleteResult,
  AgentSessionQueuedMessageMoveResult
} from '../../../../../../src/shared/agent-session/requests/agent-session-queued-message-wire'
import type { DragReorderMove } from '../../../../components/reorder/drag-reorder-positions'
import type { MobileStructuredAgentMutate } from '../../agent-session/use-mobile-structured-agent-mutation'

const CLEAR_DELETE_CONCURRENCY = 8

type QueuedMessages = readonly AgentSessionQueuedMessage[] | null | undefined

export function useMobileQueuedMessageComposerActions(args: {
  sessionKey: string
  sessionId: string | null
  messages: QueuedMessages
  reorderCapable: boolean
  enabled: boolean
  mutate: MobileStructuredAgentMutate
  onSendError: (message: string) => void
}) {
  const { messages, sessionKey, mutate, onSendError } = args
  const clear = useCallback(
    async (messageIds: string[]): Promise<boolean> => {
      if (messageIds.length === 0) {
        return false
      }
      const results = await mapSettledWithConcurrency(
        messageIds,
        CLEAR_DELETE_CONCURRENCY,
        (messageId) =>
          mutate<AgentSessionQueuedMessageDeleteResult>(
            'agentSession.queuedMessageDelete',
            'agentSession.queuedMessageDelete',
            { messageId }
          )
      )
      const dispatched = results.some(
        (result) =>
          result.status === 'fulfilled' &&
          result.value.status === 'accepted' &&
          !result.value.value.deleted &&
          result.value.value.disposition === 'dispatched'
      )
      if (dispatched) {
        onSendError('This message was already sent.')
      }
      return (
        !dispatched &&
        results.every(
          (result) => result.status === 'fulfilled' && result.value.status === 'accepted'
        )
      )
    },
    [mutate, onSendError]
  )
  const currentScope = useRef<string | null>(sessionKey)
  useLayoutEffect(() => {
    currentScope.current = sessionKey
    return () => {
      currentScope.current = null
    }
  }, [sessionKey])
  const [preview, setPreview] = useState<{
    scope: string
    source: QueuedMessages
    messages: QueuedMessages
  } | null>(null)
  const move = useCallback(
    async (move: DragReorderMove): Promise<boolean> => {
      if (!args.enabled || !messages) {
        return false
      }
      const source = messages.find((message) => message.messageId === move.movedId)
      const remaining = messages.filter((message) => message !== source)
      const anchor = 'beforeId' in move ? move.beforeId : move.afterId
      const at = remaining.findIndex((message) => message.messageId === anchor)
      if (!source || at === -1) {
        return false
      }
      remaining.splice(at + ('afterId' in move ? 1 : 0), 0, source)
      // Cards sort by position, so the preview hands the moved order the queue's own positions.
      const positions = messages.map((message) => message.position).sort((a, b) => a - b)
      setPreview({
        scope: sessionKey,
        source: messages,
        messages: remaining.map((message, index) => ({ ...message, position: positions[index]! }))
      })
      const result = await mutate<AgentSessionQueuedMessageMoveResult>(
        'agentSession.queuedMessageMove',
        'agentSession.queuedMessageMove',
        {
          messageId: move.movedId,
          ...('beforeId' in move
            ? { beforeMessageId: move.beforeId }
            : { afterMessageId: move.afterId })
        },
        () => currentScope.current === sessionKey
      )
      const accepted =
        result.status === 'accepted' &&
        (result.value.status === 'moved' || result.value.status === 'unchanged')
      if (!accepted) {
        setPreview((held) => (held?.scope === sessionKey && held.source === messages ? null : held))
        if (result.status === 'accepted' && currentScope.current === sessionKey) {
          args.onSendError('This queue changed. Try moving the message again.')
        }
      }
      return accepted
    },
    [args, messages, mutate, sessionKey]
  )
  return {
    clear,
    messages:
      preview?.scope === sessionKey && preview.source === messages ? preview.messages : messages,
    move: args.reorderCapable && args.enabled ? move : undefined
  }
}
