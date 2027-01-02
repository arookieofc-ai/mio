import { useCallback, useMemo, useRef } from 'react'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { useLatestLayoutRef } from '../../../../hooks/use-latest-ref'
import type { QueuedMessageCard } from '../../../../../../src/shared/agent-session/view/structured-agent-session-queued-cards'
import {
  QUEUE_BATCH_METHOD,
  createQueueBatchOffer,
  queueBatchAttempt,
  queueBatchClientBlock,
  queueBatchLive,
  type QueueBatchAttempt,
  type QueueBatchControl
} from '../../../../../../src/shared/agent-session/view/structured-agent-session-queue-batch'
import { structuredSessionOperationId } from '../../agent-session/structured-session-operation-id'
import { mobileAgentSessionWriteNoticeText } from '../../agent-session/agent-session-write-notice-copy'
import type { MobileStructuredSends } from '../../composer/delivery/use-mobile-structured-sends'
import type { MobileStructuredSendsOut } from '../../composer/delivery/use-mobile-structured-stop-offer'
import type { useMobileStructuredQueuedMessageControls } from './use-mobile-structured-queued-message-controls'

export type MobileQueuedBatchTurn = {
  turnId: string | null
  queueSendsNext: boolean
  sendsOut: Pick<MobileStructuredSendsOut, 'sending'>
  sends: Pick<MobileStructuredSends, 'unconfirmed' | 'hasUnconfirmed'>
}

export function useMobileQueuedBatch(
  args: Parameters<typeof useMobileStructuredQueuedMessageControls>[0],
  {
    current,
    editing,
    isEditing,
    cards,
    resolved
  }: {
    current: boolean
    editing: boolean
    isEditing: () => boolean
    cards: readonly QueuedMessageCard[]
    resolved: (accepted: boolean) => boolean
  }
): QueueBatchControl | undefined {
  const { queuedMessages, sessionKey, mutate, onSendError, batchTurn } = args
  const t = useMobileTranslation()
  const { turnId, queueSendsNext, sendsOut, sends } = batchTurn
  const { hasUnconfirmed } = sends
  const { hostSupport } = args
  const live = queueBatchLive(hostSupport?.queueBatchLive === true, turnId, queueSendsNext)
  const batchBlock = queueBatchClientBlock({
    stopping: args.batchStopping,
    prompt: args.batchPromptOpen,
    editing,
    working:
      ((args.agentWorking || queueSendsNext) && !live) || sendsOut.sending() || sends.unconfirmed,
    unavailable: !args.batchReady || !args.queueCurrent || !args.enabled || !current
  })
  const batchShown =
    hostSupport?.queuedMessages &&
    hostSupport.queueBatch &&
    cards.length >= 2 &&
    args.queuePause === null
  const offer = useMemo(() => createQueueBatchOffer(), [])
  const batchOffer = batchShown ? offer(queuedMessages, cards, batchBlock, live) : offer.clear()
  const latestOffer = useLatestLayoutRef(batchOffer)
  const attemptRef = useRef<{ sessionKey: string; attempt: QueueBatchAttempt } | null>(null)
  const sendAll = useCallback(async (): Promise<boolean> => {
    // A composer send can start or lose its reply between render and this press.
    if (
      latestOffer.current !== batchOffer ||
      isEditing() ||
      sendsOut.sending() ||
      hasUnconfirmed(sessionKey)
    ) {
      return false
    }
    const batch = batchOffer?.buildBatch?.()
    if (!batch) {
      return false
    }
    const previous = attemptRef.current
    const priorAttempt = previous?.sessionKey === sessionKey ? previous.attempt : null
    const attempt = queueBatchAttempt(batch, priorAttempt, structuredSessionOperationId)
    const active = { sessionKey, attempt }
    attemptRef.current = active
    const method = QUEUE_BATCH_METHOD
    const result = await mutate(method, method, { batch }, undefined, attempt.operationId)
    if (attemptRef.current === active) {
      if (result.status === 'rejected') {
        attemptRef.current = null
      } else if (result.status === 'unknown') {
        onSendError(mobileAgentSessionWriteNoticeText(['outcomeUnknown'], t))
      }
    }
    return resolved(result.status === 'accepted')
  }, [
    batchOffer,
    hasUnconfirmed,
    isEditing,
    latestOffer,
    mutate,
    onSendError,
    resolved,
    sendsOut,
    sessionKey,
    t
  ])
  return batchOffer ? { block: batchOffer.block, send: sendAll } : undefined
}
