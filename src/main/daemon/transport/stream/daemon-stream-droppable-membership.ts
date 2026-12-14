import {
  backgroundSessionDropCapChars,
  backgroundSessionKeepTailChars,
  dropOldestQueuedForSession
} from './daemon-stream-keep-tail-drop'
import type { PendingStreamDataBatch } from './daemon-stream-data-batch'

export function evaluateDroppableEnqueue(
  batch: PendingStreamDataBatch,
  sessionId: string,
  queuedBefore: number,
  queuedAfter: number,
  isSessionDroppable: (sessionId: string) => boolean,
  salvageDroppedData: (dropped: string) => string
): boolean {
  let sessionDroppable: boolean
  if (queuedBefore <= 0) {
    sessionDroppable = isSessionDroppable(sessionId)
    if (queuedAfter > 0 && sessionDroppable) {
      batch.droppableQueuedSessionIds.add(sessionId)
    } else {
      batch.droppableQueuedSessionIds.delete(sessionId)
    }
  } else {
    sessionDroppable = batch.droppableQueuedSessionIds.has(sessionId)
  }
  if (!sessionDroppable) {
    return false
  }

  const droppableQueued = batch.droppableQueuedSessionIds.size
  const dropCap = backgroundSessionDropCapChars(droppableQueued)
  const keepTail = backgroundSessionKeepTailChars(droppableQueued)
  if (queuedAfter > dropCap) {
    dropOldestQueuedForSession(batch, sessionId, keepTail, salvageDroppedData)
  }
  let trimmedOtherSessions = false
  let largest = batch.droppableCharsUpperBound ?? 0
  if (droppableQueued > (batch.lastEvaluatedDroppableSessionCount ?? 0) && largest > dropCap) {
    // Shared budget tightened, so producers that stopped enqueueing must also be re-trimmed.
    largest = 0
    for (const [queuedSessionId, queued] of batch.queuedCharsBySession) {
      if (queuedSessionId === sessionId || !batch.droppableQueuedSessionIds.has(queuedSessionId)) {
        continue
      }
      if (queued > dropCap) {
        dropOldestQueuedForSession(batch, queuedSessionId, keepTail, salvageDroppedData)
        trimmedOtherSessions = true
      }
      largest = Math.max(largest, batch.queuedCharsBySession.get(queuedSessionId) ?? 0)
    }
  }
  batch.droppableCharsUpperBound = Math.max(largest, batch.queuedCharsBySession.get(sessionId) ?? 0)
  batch.lastEvaluatedDroppableSessionCount = droppableQueued
  return trimmedOtherSessions
}

export function refreshDroppableSessionMembership(
  batches: Iterable<PendingStreamDataBatch>,
  sessionId: string,
  droppable: boolean
): void {
  for (const batch of batches) {
    const queued = batch.queuedCharsBySession.get(sessionId) ?? 0
    if (queued > 0 && droppable) {
      batch.droppableQueuedSessionIds.add(sessionId)
      batch.droppableCharsUpperBound = Math.max(batch.droppableCharsUpperBound ?? 0, queued)
    } else {
      batch.droppableQueuedSessionIds.delete(sessionId)
    }
  }
}
