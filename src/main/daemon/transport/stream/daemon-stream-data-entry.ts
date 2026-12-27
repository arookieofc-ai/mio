import type { PendingStreamDataBatch, StreamQueueEntry } from './daemon-stream-data-batch'
import {
  clampToSafeBulkWriteSplitIndex,
  type StreamFrames,
  type StreamWriteChunk
} from '../framing/daemon-stream-data-split'
import {
  accountDaemonStreamEntry,
  releaseDaemonStreamEntry
} from './daemon-stream-entry-accounting'

const BULK_WRITE_SLICE_CHARS = 64 * 1024
const MAX_COALESCED_DATA_CHUNKS = 64

export type DaemonStreamEnqueueOptions = {
  flushImmediately?: boolean
  flushMaxChars?: number
  rawLength?: number
  transformed?: boolean
  seq?: number
}

export function appendDaemonStreamData(
  batch: PendingStreamDataBatch,
  sessionId: string,
  data: string,
  options: DaemonStreamEnqueueOptions
): number {
  const last = batch.queue.at(-1)
  // Control and transformed spans mark indivisible source-stream positions.
  if (
    last?.sessionId === sessionId &&
    !last.control &&
    !last.transformed &&
    options.transformed !== true
  ) {
    const previousLength = daemonStreamEntryDataLength(last)
    const combinedLength = previousLength + data.length
    const rawLengthBefore = last.sequenceChars ?? previousLength
    const combinedRawLength = rawLengthBefore + (options.rawLength ?? data.length)
    last.sequenceChars = combinedRawLength === combinedLength ? undefined : combinedRawLength
    last.seq = options.seq
    if (last.dataChunks) {
      last.dataChunks.push(data)
      last.dataLength = combinedLength
      if (last.dataChunks.length >= MAX_COALESCED_DATA_CHUNKS) {
        materializeDaemonStreamEntryData(last)
      }
    } else if (last.data.length === 0) {
      last.data = data
    } else if (data.length > 0) {
      last.dataChunks = [last.data, data]
      last.dataLength = combinedLength
    }
  } else {
    const entry: StreamQueueEntry = { sessionId, data }
    if (options.rawLength !== undefined && options.rawLength !== data.length) {
      entry.sequenceChars = options.rawLength
    }
    if (options.transformed) {
      entry.transformed = true
    }
    if (options.seq !== undefined) {
      entry.seq = options.seq
    }
    batch.queue.push(accountDaemonStreamEntry(batch, entry))
  }
  batch.queuedChars += data.length
  const queuedAfter = (batch.queuedCharsBySession.get(sessionId) ?? 0) + data.length
  batch.queuedCharsBySession.set(sessionId, queuedAfter)
  return queuedAfter
}

export function takeDaemonStreamDataSlice(
  batch: PendingStreamDataBatch,
  entry: StreamQueueEntry
): { data: string; sequenceChars: number; complete: boolean } {
  const entryData = materializeDaemonStreamEntryData(entry)
  const end =
    entry.transformed || entryData.length <= BULK_WRITE_SLICE_CHARS
      ? entryData.length
      : clampToSafeBulkWriteSplitIndex(entryData, BULK_WRITE_SLICE_CHARS)
  const data = entryData.slice(0, end)
  const entrySequenceChars = entry.sequenceChars ?? entryData.length
  const sequenceChars = entry.transformed
    ? entrySequenceChars
    : entrySequenceChars === 0
      ? 0
      : data.length
  const complete = end >= entryData.length
  if (complete) {
    releaseDaemonStreamEntry(batch, entry)
  } else {
    entry.data = entryData.slice(end)
    const remainingSequenceChars = entrySequenceChars - sequenceChars
    entry.sequenceChars =
      remainingSequenceChars === entry.data.length ? undefined : remainingSequenceChars
  }
  batch.queuedChars -= data.length
  const remaining = (batch.queuedCharsBySession.get(entry.sessionId) ?? data.length) - data.length
  if (remaining <= 0) {
    batch.queuedCharsBySession.delete(entry.sessionId)
    batch.droppableQueuedSessionIds.delete(entry.sessionId)
  } else {
    batch.queuedCharsBySession.set(entry.sessionId, remaining)
  }
  return { data, sequenceChars, complete }
}

function removeSessionEntries(
  batch: PendingStreamDataBatch,
  sessionId: string
): StreamQueueEntry[] {
  let start = batch.queue.length
  let tailBytes = 0
  while (start > 0 && batch.queue[start - 1].sessionId === sessionId) {
    start--
    tailBytes += batch.queue[start].retainedBytes ?? 0
  }
  if (start === 0) {
    const entries = batch.queue
    batch.queue = []
    return entries
  }
  if (tailBytes === batch.queuedMetadataBytesBySession.get(sessionId)) {
    return batch.queue.splice(start)
  }

  const flushed: StreamQueueEntry[] = []
  let retained = 0
  for (const entry of batch.queue) {
    if (entry.sessionId === sessionId) {
      flushed.push(entry)
    } else {
      batch.queue[retained++] = entry
    }
  }
  batch.queue.length = retained
  return flushed
}

function takeDaemonStreamSession(
  batch: PendingStreamDataBatch,
  sessionId: string
): StreamQueueEntry[] {
  const flushed = removeSessionEntries(batch, sessionId)
  for (const entry of flushed) {
    batch.queuedChars -= daemonStreamEntryDataLength(entry)
  }
  batch.queuedCharsBySession.delete(sessionId)
  batch.queuedMetadataBytesBySession.delete(sessionId)
  batch.droppableQueuedSessionIds.delete(sessionId)
  if (batch.queue.length === 0 && batch.timer) {
    clearTimeout(batch.timer)
    batch.timer = null
  }
  return flushed
}

export function daemonStreamEntryDataLength(entry: StreamQueueEntry): number {
  return entry.dataLength ?? entry.data.length
}

export function materializeDaemonStreamEntryData(entry: StreamQueueEntry): string {
  if (entry.dataChunks) {
    entry.data = entry.dataChunks.join('')
    entry.dataChunks = undefined
    entry.dataLength = undefined
  }
  return entry.data
}

export function flushDaemonStreamSession(
  batch: PendingStreamDataBatch,
  sessionId: string,
  maxLineBytes: number,
  frames: StreamFrames,
  // False for control frames: they carry no output, so they earn no delivery credit.
  write: (line: StreamWriteChunk, carriesSessionOutput?: boolean) => void
): void {
  for (const entry of takeDaemonStreamSession(batch, sessionId)) {
    if (entry.control) {
      write(frames.control(entry.control), false)
    } else {
      frames.data(
        { write },
        entry.sessionId,
        materializeDaemonStreamEntryData(entry),
        maxLineBytes,
        entry.sequenceChars ?? daemonStreamEntryDataLength(entry),
        entry.seq,
        entry.transformed
      )
    }
  }
}
