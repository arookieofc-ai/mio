import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { useLatestLayoutRef } from '@/hooks/useLatestRef'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import {
  useNativeChatViewGuard,
  useNativeChatViewGuardRef
} from '../pane/ownership/native-chat-view-memory'
import { runWithFinally } from '@/lib/run-with-finally'
import { structuredSessionOperationId } from '../session/structured/writes/structured-agent-session-operation-id'
import {
  getStructuredAgentSessionPendingSends,
  structuredAgentSessionSendsHeld
} from '../session/structured/delivery/structured-agent-session-pending-sends'
import {
  AGENT_SESSION_QUEUE_BATCH_LIVE_RUNTIME_CAPABILITY,
  AGENT_SESSION_QUEUE_BATCH_RUNTIME_CAPABILITY
} from '../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import type { AgentSessionQueuedMessage } from '../../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import {
  QUEUE_BATCH_METHOD,
  createQueueBatchOffer,
  queueBatchAttempt,
  queueBatchClientBlock,
  queueBatchLive,
  type QueueBatchAttempt
} from '../../../../../shared/agent-session/view/structured-agent-session-queue-batch'
import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import type { QueuedMessageReorder } from './use-structured-agent-session-queued-reorder'
import { unconfirmedSendAwaitsHost } from './structured-agent-session-sending-queued-cards'
import type {
  QueuedMessagesPendingAction,
  useStructuredAgentSessionQueuedMessages
} from './use-structured-agent-session-queued-messages'

export function useQueuedMessageIds(messages: readonly AgentSessionQueuedMessage[] | null) {
  return useMemo(() => (messages ?? []).map(({ messageId }) => messageId), [messages])
}

const NONE_IN_FLIGHT: ReadonlyMap<string, QueuedMessagesPendingAction> = new Map()
/** Held by header actions so each refuses the others. Message IDs never contain NUL. */
export const QUEUE_KEY = '\u0000queue'

export function useQueuedMessageActions({
  begin,
  isEditing
}: {
  begin: (messageId: string) => Promise<void>
  isEditing: () => boolean
}) {
  // Keep the guard with the tab and read synchronously to catch same-frame presses.
  const [inFlight, setInFlight, readInFlight] = useNativeChatViewGuard(
    'queue-in-flight',
    NONE_IN_FLIGHT
  )
  const run = useCallback(
    async <T>(
      keys: readonly string[],
      pending: QueuedMessagesPendingAction,
      action: () => Promise<T>
    ): Promise<T | false> => {
      const held = readInFlight()
      if (held.get(QUEUE_KEY) === 'sendAll' || keys.some((key) => held.has(key))) {
        return false
      }
      setInFlight((current) => new Map([...current, ...keys.map((key) => [key, pending] as const)]))
      return await runWithFinally(action, () => {
        const completed = new Set(keys)
        setInFlight((current) => {
          const next = new Map([...current].filter(([key]) => !completed.has(key)))
          return next.size === 0 ? NONE_IN_FLIGHT : next
        })
      })
    },
    [readInFlight, setInFlight]
  )
  const edit = useCallback(
    async (messageId: string) => {
      if (readInFlight().get(QUEUE_KEY) !== 'sendAll') {
        await begin(messageId)
      }
    },
    [begin, readInFlight]
  )
  const runBatch = useCallback(
    (messageIds: readonly string[], action: () => Promise<boolean>) =>
      readInFlight().size === 0 && !isEditing()
        ? run([QUEUE_KEY, ...messageIds], 'sendAll', action)
        : Promise.resolve(false),
    [isEditing, readInFlight, run]
  )
  return { inFlight, readInFlight, run, edit, runBatch }
}

export function useStructuredAgentSessionQueueBatch(
  args: Parameters<typeof useStructuredAgentSessionQueuedMessages>[0],
  {
    cards,
    reordered,
    editing,
    busy,
    run,
    stableMessages
  }: {
    cards: QueuedMessageCard[]
    /** The queue as of its card revision: a blocker-only publication keeps this identity. */
    stableMessages: readonly AgentSessionQueuedMessage[] | null
    reordered: { cards: QueuedMessageCard[]; reorder?: QueuedMessageReorder }
    editing: boolean
    busy: boolean
    run: (messageIds: string[], action: () => Promise<boolean>) => Promise<boolean>
  }
) {
  const { admit, capturePresentation, queuedMessages, batchCurrent } = args
  const { sessionId } = args.editTransport
  const capTarget = cards.length >= 2 ? args.editTransport.target : null
  const cap = useStructuredAgentSessionHostCapabilityState(
    capTarget,
    AGENT_SESSION_QUEUE_BATCH_RUNTIME_CAPABILITY,
    false,
    true
  )
  // Asked only of a batch host, from its cached status: an older host is never asked again.
  const liveCap = useStructuredAgentSessionHostCapabilityState(
    cap === 'supported' ? capTarget : null,
    AGENT_SESSION_QUEUE_BATCH_LIVE_RUNTIME_CAPABILITY,
    false,
    true
  )
  const live = queueBatchLive(liveCap === 'supported', args.turnId, args.queueSendsNext === true)
  const joinsTurn = live !== undefined
  const { sending, submissions } = args
  // A send whose outcome is unknown may already be in the running turn: wait rather than join it.
  const unconfirmed = useMemo(
    () => unconfirmedSendAwaitsHost(sending ?? [], stableMessages, submissions),
    [sending, stableMessages, submissions]
  )
  const batchBlock = queueBatchClientBlock({
    stopping: args.stopping,
    prompt: args.hasPendingPrompt,
    editing,
    working: (args.isWorking && !joinsTurn) || busy || unconfirmed,
    unavailable:
      !batchCurrent ||
      !args.enabled ||
      reordered.reorder?.pending ||
      (reordered.cards !== cards &&
        reordered.cards.some((card, index) => cards[index]?.messageId !== card.messageId))
  })
  const batchShown = cap === 'supported' && cards.length >= 2 && args.queuePause === null
  const offer = useMemo(() => createQueueBatchOffer(), [])
  const batchOffer = batchShown ? offer(queuedMessages, cards, batchBlock, live) : offer.clear()
  const latestOffer = useLatestLayoutRef(batchOffer)
  const batchAttempt = useNativeChatViewGuardRef<QueueBatchAttempt | null>(
    'queue-batch-attempt',
    null
  )
  const sendAll = useCallback(async (): Promise<boolean> => {
    // A composer send may start or lose its reply before the next render.
    const pending = getStructuredAgentSessionPendingSends(sessionId)
    if (
      latestOffer.current !== batchOffer ||
      structuredAgentSessionSendsHeld(sessionId) ||
      pending.some((entry) => entry.phase === 'sending') ||
      unconfirmedSendAwaitsHost(pending, stableMessages, submissions)
    ) {
      return false
    }
    const batch = batchOffer?.buildBatch?.()
    if (!batch) {
      return false
    }
    return run(batch.messageIds, async () => {
      const action = admit()
      if (!action) {
        return false
      }
      const attempt = queueBatchAttempt(batch, batchAttempt.current, structuredSessionOperationId)
      const isCurrent = capturePresentation()
      const outcome = await action.write(
        QUEUE_BATCH_METHOD,
        QUEUE_BATCH_METHOD,
        { batch },
        attempt.operationId
      )
      batchAttempt.current =
        outcome.kind === 'done' ||
        (outcome.kind === 'not-done' &&
          (outcome.failure.kind === 'unconfirmed' ||
            (outcome.failure.kind === 'refused' &&
              outcome.failure.code === 'agent_session_operation_unknown')))
          ? attempt
          : null
      if (outcome.kind === 'not-done' && isCurrent()) {
        toast.error(outcome.notice)
      }
      return outcome.kind === 'done'
    })
  }, [
    admit,
    batchAttempt,
    batchOffer,
    capturePresentation,
    latestOffer,
    run,
    sessionId,
    stableMessages,
    submissions
  ])
  return batchOffer ? { block: batchOffer.block, send: sendAll } : undefined
}
