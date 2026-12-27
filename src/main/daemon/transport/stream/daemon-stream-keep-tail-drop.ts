/** Thin the monitoring stream while retaining the complete daemon model for snapshot recovery. */
import { clampToSafeSplitIndex } from '../framing/daemon-stream-data-split'
import { recordDaemonStreamBacklogEvent } from './daemon-stream-backlog-probe'
import type { PendingStreamDataBatch } from './daemon-stream-data-batch'
import type { DataGapEvent } from '../../protocol/daemon-stream-events'
import {
  accountDaemonStreamEntry,
  releaseDaemonStreamEntry
} from './daemon-stream-entry-accounting'
import {
  daemonStreamEntryDataLength,
  materializeDaemonStreamEntryData
} from './daemon-stream-data-entry'

// Keep enough tail for a full TUI repaint; the 2x drop cap limits trimming churn.
const BACKGROUND_SESSION_KEEP_TAIL_CHARS = 512 * 1024
const BACKGROUND_SESSION_MIN_KEEP_TAIL_CHARS = 64 * 1024
// Share the tail budget across sessions to limit aggregate backlog, subject to each session's minimum.
const BACKGROUND_GLOBAL_KEEP_BUDGET_CHARS = 2 * 1024 * 1024

export function backgroundSessionKeepTailChars(droppableSessionsWithQueuedData: number): number {
  return Math.min(
    BACKGROUND_SESSION_KEEP_TAIL_CHARS,
    Math.max(
      BACKGROUND_SESSION_MIN_KEEP_TAIL_CHARS,
      Math.floor(BACKGROUND_GLOBAL_KEEP_BUDGET_CHARS / Math.max(1, droppableSessionsWithQueuedData))
    )
  )
}

export function backgroundSessionDropCapChars(droppableSessionsWithQueuedData: number): number {
  return backgroundSessionKeepTailChars(droppableSessionsWithQueuedData) * 2
}
// Bound query salvage across repeated drops; re-salvage prior entries to retain query order.
const DROPPED_QUERY_SALVAGE_MAX_CHARS = 4096

/** Gaps reset downstream previews, so kept tails may begin inside escapes; control events survive trimming. */
export function dropOldestQueuedForSession(
  batch: PendingStreamDataBatch,
  sessionId: string,
  keepTailChars: number,
  salvageDroppedData: (dropped: string) => string
): void {
  let toDrop = (batch.queuedCharsBySession.get(sessionId) ?? 0) - keepTailChars
  if (toDrop <= 0) {
    return
  }
  const totalDropped = toDrop
  let droppedSequenceChars = 0
  let salvaged = ''
  const salvageIntoCap = (dropped: string): void => {
    if (salvaged.length >= DROPPED_QUERY_SALVAGE_MAX_CHARS) {
      return
    }
    salvaged = (salvaged + salvageDroppedData(dropped)).slice(0, DROPPED_QUERY_SALVAGE_MAX_CHARS)
  }
  let existingGap: DataGapEvent | null = null
  let insertGapAt = -1
  let scanned = 0
  let retained = 0
  for (; scanned < batch.queue.length && toDrop > 0; scanned++) {
    const entry = batch.queue[scanned]
    if (entry.sessionId !== sessionId || entry.control) {
      if (entry.sessionId === sessionId && entry.control?.event === 'dataGap') {
        existingGap = entry.control
      }
    } else if (daemonStreamEntryDataLength(entry) <= toDrop) {
      const entryData = materializeDaemonStreamEntryData(entry)
      toDrop -= entryData.length
      droppedSequenceChars += entry.sequenceChars ?? entryData.length
      salvageIntoCap(entryData)
      if (insertGapAt === -1) {
        insertGapAt = retained
      }
      releaseDaemonStreamEntry(batch, entry)
      continue
    } else {
      const entryData = materializeDaemonStreamEntryData(entry)
      const cut = clampToSafeSplitIndex(entryData, 0, toDrop)
      if (cut > 0) {
        const entrySequenceChars = entry.sequenceChars ?? entryData.length
        const cutSequenceChars = entrySequenceChars === 0 ? 0 : cut
        droppedSequenceChars += cutSequenceChars
        salvageIntoCap(entryData.slice(0, cut))
        entry.data = entryData.slice(cut)
        const remainingSequenceChars = entrySequenceChars - cutSequenceChars
        entry.sequenceChars =
          remainingSequenceChars === entry.data.length ? undefined : remainingSequenceChars
        if (insertGapAt === -1) {
          insertGapAt = retained
        }
      }
      toDrop = 0
    }
    batch.queue[retained++] = entry
  }
  if (retained < scanned) {
    batch.queue.splice(retained, scanned - retained)
  }
  const dropped = totalDropped - toDrop
  if (dropped <= 0) {
    return
  }
  batch.queuedChars -= dropped
  batch.queuedCharsBySession.set(
    sessionId,
    Math.max(0, (batch.queuedCharsBySession.get(sessionId) ?? 0) - dropped)
  )
  if (existingGap) {
    const priorSequenceChars = existingGap.payload.sequenceChars ?? existingGap.payload.droppedChars
    existingGap.payload.droppedChars += dropped
    existingGap.payload.sequenceChars = priorSequenceChars + droppedSequenceChars
  } else {
    recordDaemonStreamBacklogEvent('backgroundKeepTailDrop', {
      sessionIdSuffix: sessionId.slice(-10),
      droppedChars: dropped
    })
    batch.queue.splice(
      Math.max(0, insertGapAt),
      0,
      accountDaemonStreamEntry(batch, {
        sessionId,
        data: '',
        control: {
          type: 'event',
          event: 'dataGap',
          sessionId,
          payload: { droppedChars: dropped, sequenceChars: droppedSequenceChars }
        }
      })
    )
    insertGapAt = Math.max(0, insertGapAt) + 1
  }
  if (salvaged.length > 0) {
    // Deliver salvaged queries after the gap so programs waiting on their replies can proceed.
    const at = existingGap
      ? batch.queue.findIndex((e) => e.control === existingGap) + 1
      : insertGapAt
    batch.queue.splice(
      at,
      0,
      accountDaemonStreamEntry(batch, { sessionId, data: salvaged, sequenceChars: 0 })
    )
    batch.queuedChars += salvaged.length
    batch.queuedCharsBySession.set(
      sessionId,
      (batch.queuedCharsBySession.get(sessionId) ?? 0) + salvaged.length
    )
  }
}
