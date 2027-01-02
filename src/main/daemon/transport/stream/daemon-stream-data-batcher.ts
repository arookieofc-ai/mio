import type { Socket } from 'node:net'
import { NDJSON_MAX_LINE_BYTES } from '../../../../shared/json-stream/main-process-ndjson-framer'
import { recordDaemonStreamBacklogEvent } from './daemon-stream-backlog-probe'
import { DaemonStreamBackpressure } from './daemon-stream-backpressure'
import {
  accountDaemonStreamEntry,
  releaseDaemonStreamEntry
} from './daemon-stream-entry-accounting'
import { DaemonStreamHeldRefill } from './daemon-stream-held-refill'
import { streamFramesFor } from '../framing/daemon-stream-data-split'
import {
  createPendingStreamDataBatch,
  type PendingStreamDataBatch
} from './daemon-stream-data-batch'
import type { DaemonEvent } from '../../protocol/daemon-stream-events'
import {
  appendDaemonStreamData,
  flushDaemonStreamSession,
  takeDaemonStreamDataSlice,
  type DaemonStreamEnqueueOptions
} from './daemon-stream-data-entry'
import {
  evaluateDroppableEnqueue,
  refreshDroppableSessionMembership
} from './daemon-stream-droppable-membership'
import type { DaemonStreamDataBatcherOptions } from './daemon-stream-data-batcher-options'
import type { ConnectedDaemonClient } from '../../server/daemon-client-connections'

// Resolve framing at flush time so replacement streams use their own negotiated format.
type StreamDataClient = Pick<ConnectedDaemonClient, 'streamSocket' | 'streamFraming'>

// Both daemon and main batch output; a short interval limits their combined echo delay.
const STREAM_DATA_BATCH_INTERVAL_MS = 2

// Keep the socket FIFO shallow so bulk output cannot bury interactive replies.
// Stay above the socket high-water mark so held writes have a drain wake-up.
const SHALLOW_SOCKET_WRITE_GATE_BYTES =
  process.env.MIO_DAEMON_SHALLOW_SOCKET_GATE === '0' ? Number.POSITIVE_INFINITY : 128 * 1024
// Last resort for handles without pause support; actual memory bounds come from producer backpressure.
const HELD_WRITE_THROUGH_TOTAL_CHARS = 32 * 1024 * 1024
// Let small sessions bypass held floods when event-loop load defeats the interactive fast path.
const SMALL_SESSION_HOLD_BYPASS_CHARS = 4 * 1024

export class DaemonStreamDataBatcher {
  private pendingByClient = new Map<string, PendingStreamDataBatch>()
  private maxLineBytes: number
  private readonly backpressure: DaemonStreamBackpressure | undefined
  private readonly heldRefill = new DaemonStreamHeldRefill((clientId) => this.flush(clientId))
  private isSessionDroppable: (sessionId: string) => boolean
  private salvageDroppedData: (dropped: string) => string

  constructor(
    private readonly getClient: (clientId: string) => StreamDataClient | undefined,
    options: DaemonStreamDataBatcherOptions = {}
  ) {
    this.maxLineBytes = Math.max(1, options.maxLineBytes ?? NDJSON_MAX_LINE_BYTES)
    const isBackgroundDroppable = options.isSessionDroppable ?? (() => false)
    // Keep-tail dropping also lets stalled foreground producers run past unreachable consumers.
    this.isSessionDroppable = (sessionId) =>
      this.backpressure?.isStallReleased(sessionId) === true || isBackgroundDroppable(sessionId)
    this.salvageDroppedData = options.salvageDroppedData ?? (() => '')
    this.backpressure = options.onProducerBackpressureChanged
      ? new DaemonStreamBackpressure(
          options.onProducerBackpressureChanged,
          this.isSessionDroppable,
          (sessionId) => this.refreshSessionDroppability(sessionId),
          options
        )
      : undefined
  }

  enqueue(
    clientId: string,
    sessionId: string,
    data: string,
    options: DaemonStreamEnqueueOptions = {}
  ): void {
    const client = this.getClient(clientId)
    if (!client?.streamSocket || client.streamSocket.destroyed) {
      return
    }

    this.backpressure?.noteSessionOutput(sessionId)
    const batch = this.getOrCreateBatch(clientId)
    const queuedAfter = appendDaemonStreamData(batch, sessionId, data, options)
    const queuedBefore = queuedAfter - data.length
    const trimmedOtherSessions = evaluateDroppableEnqueue(
      batch,
      sessionId,
      queuedBefore,
      queuedAfter,
      this.isSessionDroppable,
      this.salvageDroppedData
    )
    this.updateBackpressure(clientId, batch, trimmedOtherSessions ? undefined : sessionId)

    if (
      options.flushImmediately === true &&
      (!batch.droppableQueuedSessionIds.has(sessionId) ||
        client.streamSocket.writableLength < SHALLOW_SOCKET_WRITE_GATE_BYTES) &&
      (batch.queuedCharsBySession.get(sessionId) ?? 0) <=
        (options.flushMaxChars ?? Number.POSITIVE_INFINITY)
    ) {
      this.flushSession(clientId, sessionId)
      return
    }
    if (!batch.timer) {
      batch.timer = setTimeout(() => this.flush(clientId), STREAM_DATA_BATCH_INTERVAL_MS)
    }
  }

  /** Preserve control events at their position in the session stream. */
  enqueueControlEvent(clientId: string, sessionId: string, control: DaemonEvent): void {
    const client = this.getClient(clientId)
    if (!client?.streamSocket || client.streamSocket.destroyed) {
      return
    }
    const batch = this.getOrCreateBatch(clientId)
    batch.queue.push(accountDaemonStreamEntry(batch, { sessionId, data: '', control }))
    this.updateBackpressure(clientId, batch, sessionId)
    if (!batch.timer) {
      batch.timer = setTimeout(() => this.flush(clientId), STREAM_DATA_BATCH_INTERVAL_MS)
    }
  }

  refreshSessionDroppability(sessionId: string): void {
    const droppable = this.isSessionDroppable(sessionId)
    refreshDroppableSessionMembership(this.pendingByClient.values(), sessionId, droppable)
    this.backpressure?.refreshSession(sessionId)
  }

  private getOrCreateBatch(clientId: string): PendingStreamDataBatch {
    let batch = this.pendingByClient.get(clientId)
    if (!batch) {
      batch = createPendingStreamDataBatch()
      this.pendingByClient.set(clientId, batch)
    }
    return batch
  }

  queuedCharsForClient(clientId: string): number {
    return this.pendingByClient.get(clientId)?.queuedChars ?? 0
  }

  flush(clientId: string): void {
    const batch = this.pendingByClient.get(clientId)
    if (!batch) {
      return
    }

    if (batch.timer) {
      clearTimeout(batch.timer)
      batch.timer = null
    }

    const client = this.getClient(clientId)
    if (!client?.streamSocket || client.streamSocket.destroyed) {
      // Reconnection restores from the daemon model, so the disconnected stream copy can be discarded.
      this.clear(clientId)
      return
    }

    const socket = client.streamSocket
    const frames = streamFramesFor(client.streamFraming)
    // Holding one entry must hold that session's later entries to preserve byte order.
    let heldSessions: Set<string> | undefined
    let retained: PendingStreamDataBatch['queue'] | undefined
    const hold = (entry: PendingStreamDataBatch['queue'][number]): void => {
      ;(heldSessions ??= new Set()).add(entry.sessionId)
      ;(retained ??= []).push(entry)
    }
    let consumed = 0
    const writeBatchLimit = Math.min(socket.writableHighWaterMark, SHALLOW_SOCKET_WRITE_GATE_BYTES)
    let corked =
      batch.queue.length > 1 && socket.writableCorked === 0 && socket.writableLength === 0
    if (corked) {
      socket.cork()
    }
    try {
      while (consumed < batch.queue.length) {
        const entry = batch.queue[consumed]
        if (corked && socket.writableLength >= writeBatchLimit) {
          socket.uncork()
          corked = socket.writableLength === 0
          if (corked) {
            socket.cork()
          }
        }
        const socketDeep = (socket.writableLength ?? 0) >= SHALLOW_SOCKET_WRITE_GATE_BYTES
        if (entry.control) {
          consumed++
          // Holding gaps lets repeated background drops coalesce without filling the socket with markers.
          if (
            heldSessions?.has(entry.sessionId) ||
            (socketDeep && entry.control.event === 'dataGap')
          ) {
            hold(entry)
            continue
          }
          releaseDaemonStreamEntry(batch, entry)
          // Control frames carry no output, so they earn the session no delivery credit.
          const control = frames.control(entry.control)
          this.write(clientId, entry.sessionId, socket, control, undefined, false)
          continue
        }
        if (socketDeep && batch.queuedChars <= HELD_WRITE_THROUGH_TOTAL_CHARS) {
          const sessionHeld = batch.queuedCharsBySession.get(entry.sessionId) ?? 0
          if (
            heldSessions?.has(entry.sessionId) ||
            batch.droppableQueuedSessionIds.has(entry.sessionId) ||
            sessionHeld > SMALL_SESSION_HOLD_BYPASS_CHARS
          ) {
            // Hold bulk while small sessions bypass it; drain and refill callbacks resume flushing.
            hold(entry)
            consumed++
            continue
          }
        } else if (socketDeep) {
          // Write through above the fallback cap for producers without pause support.
          recordDaemonStreamBacklogEvent('heldWriteThrough', {
            heldChars: batch.queuedChars,
            socketBufferedBytes: socket.writableLength ?? 0
          })
        }
        const slice = takeDaemonStreamDataSlice(batch, entry)
        if (slice.complete) {
          consumed++
        }
        frames.data(
          { write: (line) => this.write(clientId, entry.sessionId, socket, line) },
          entry.sessionId,
          slice.data,
          this.maxLineBytes,
          slice.sequenceChars,
          entry.seq,
          entry.transformed
        )
      }
    } finally {
      if (consumed === batch.queue.length) {
        batch.queue.length = 0
      } else {
        batch.queue.copyWithin(0, consumed)
        batch.queue.length -= consumed
      }
      if (corked) {
        socket.uncork()
      }
    }
    this.updateBackpressure(clientId, batch)
    if (retained && retained.length > 0) {
      batch.queue = retained
      // Refill on a real frame's completion instead of waiting for the entire socket buffer to drain.
      if (!socket.destroyed) {
        const sessionId = retained[0].sessionId
        this.heldRefill.arm(clientId, frames.noop(sessionId), (line, complete) =>
          this.write(clientId, sessionId, socket, line, complete, false)
        )
      }
      return
    }
    this.pendingByClient.delete(clientId)
  }

  private write(
    clientId: string,
    sessionId: string,
    socket: Socket,
    line: string | Buffer,
    onComplete?: () => void,
    carriesSessionOutput = true
  ): void {
    if (this.backpressure) {
      this.backpressure.write(clientId, sessionId, socket, line, onComplete, carriesSessionOutput)
    } else {
      socket.write(line, onComplete)
    }
  }

  private updateBackpressure(
    clientId: string,
    batch: PendingStreamDataBatch,
    changedSessionId?: string
  ): void {
    this.backpressure?.setQueued(
      clientId,
      batch.queuedCharsBySession,
      batch.queuedMetadataBytesBySession,
      changedSessionId
    )
  }

  private flushSession(clientId: string, sessionId: string): void {
    const batch = this.pendingByClient.get(clientId)
    if (!batch) {
      return
    }

    const client = this.getClient(clientId)
    if (!client?.streamSocket || client.streamSocket.destroyed) {
      this.clear(clientId)
      return
    }

    const socket = client.streamSocket
    const frames = streamFramesFor(client.streamFraming)
    flushDaemonStreamSession(batch, sessionId, this.maxLineBytes, frames, (line, carries) =>
      this.write(clientId, sessionId, socket, line, undefined, carries)
    )
    if (batch.queue.length === 0) {
      this.pendingByClient.delete(clientId)
    }
    this.updateBackpressure(clientId, batch, sessionId)
  }

  /** Preserve queued payloads while resetting state tied to the replaced socket. */
  replaceStream(clientId: string): void {
    const batch = this.pendingByClient.get(clientId)
    if (batch?.timer) {
      clearTimeout(batch.timer)
      batch.timer = null
    }
    this.heldRefill.clear(clientId)
    this.backpressure?.clear(clientId)
  }

  clear(clientId?: string): void {
    for (const id of clientId === undefined ? this.pendingByClient.keys() : [clientId]) {
      const batch = this.pendingByClient.get(id)
      if (batch?.timer) {
        clearTimeout(batch.timer)
      }
      this.pendingByClient.delete(id)
    }
    this.heldRefill.clear(clientId)
    this.backpressure?.clear(clientId)
  }
}
