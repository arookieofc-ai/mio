import type { Socket } from 'node:net'
import {
  DaemonStreamClientBacklogs,
  measureDaemonStreamBacklog,
  measureOwnedSessionBytes
} from './daemon-stream-client-backlog'
import { PausedSessionDeliveries } from './daemon-stream-paused-deliveries'
import type { DaemonStreamDataBatcherOptions } from './daemon-stream-data-batcher-options'
import { LongPauseLogLimiter } from '../../../../shared/terminal/pty/flow-control/long-pause-log-limiter'

// Each session pauses on its own backlog so a flooding sibling cannot queue ahead of an interactive one.
// Worst case held per session is SESSION_HIGH_WATER_BYTES plus one PTY read.
const SESSION_HIGH_WATER_BYTES = 256 * 1024
const SESSION_LOW_WATER_BYTES = 128 * 1024
// Last resort when many sessions flood at once: tighter per-session watermarks until the total drains.
const HIGH_WATER_BYTES = 4 * 1024 * 1024
const LOW_WATER_BYTES = 1024 * 1024
const PRESSURED_SESSION_HIGH_WATER_BYTES = 64 * 1024
const PRESSURED_SESSION_LOW_WATER_BYTES = 32 * 1024

type StallReason = 'input' | 'timeout' | 'released' | 'terminating' | 'exited'

type DaemonStreamBackpressureOptions = Pick<
  DaemonStreamDataBatcherOptions,
  'isSessionAttachedToClient' | 'onLongProducerPause' | 'incarnationOf'
>

/** Counts held strings and socket writes together, including small writes that bypass the hold. */
export class DaemonStreamBackpressure {
  private readonly clients = new DaemonStreamClientBacklogs()
  private readonly pausedAtBySession = new Map<string, number>()
  private lastBytesBySession = new Map<string, number>()
  private lastTotalBytes = 0
  private canUpdateSingleSession = true
  private unowned?: Map<string, Set<string>>
  // Keep-tail dropping bounds stalled consumers; pausing again would freeze the shell behind them.
  private readonly stallReleasedSessions = new Set<string>()
  private pressured = false
  // Cleared on resume, so a delivery credit never outlives its pause.
  private readonly deliveries = new PausedSessionDeliveries()
  // Terminating, exited or viewerless producers: skipped until 'released' or their output drains.
  private readonly unpausableSessions = new Set<string>()
  // The producer incarnation each pause or exited record belongs to; a respawn under the same id starts clean.
  private readonly recordIncarnation = new Map<string, string | undefined>()
  private readonly longPauseLog = new LongPauseLogLimiter()

  constructor(
    private readonly setPaused: NonNullable<
      DaemonStreamDataBatcherOptions['onProducerBackpressureChanged']
    >,
    private readonly isDroppable: (sessionId: string) => boolean,
    // Stall release must reconcile cached droppability for already-queued data.
    private readonly onDroppabilityChanged: (sessionId: string) => void = () => {},
    options: DaemonStreamBackpressureOptions = {}
  ) {
    this.ownsSession = options.isSessionAttachedToClient ?? (() => true)
    this.reportLongPause = options.onLongProducerPause ?? (() => {})
    this.incarnationOf = options.incarnationOf ?? (() => undefined)
  }

  private readonly ownsSession: (clientId: string, sessionId: string) => boolean
  private readonly reportLongPause: (details: Record<string, unknown>) => void
  private readonly incarnationOf: (sessionId: string) => string | undefined

  setQueued(
    clientId: string,
    queuedChars: ReadonlyMap<string, number>,
    queuedMetadataBytes: ReadonlyMap<string, number> = new Map(),
    changedSessionId?: string
  ): void {
    const client = this.clients.getOrCreate(clientId)
    const sessionId = client.syncQueued(queuedChars, queuedMetadataBytes, changedSessionId)
    this.clients.prune(clientId, client)
    if (sessionId !== undefined) {
      this.refreshSession(sessionId)
    } else {
      this.refresh()
    }
  }

  write(
    clientId: string,
    sessionId: string,
    socket: Pick<Socket, 'write'>,
    line: string | Buffer,
    onComplete?: () => void,
    // A no-op refill frame moves none of this session's output, so it is not its delivery.
    carriesSessionOutput = true
  ): void {
    const client = this.clients.getOrCreate(clientId)
    const bytes = client.beginWrite(sessionId, line)
    this.refreshSession(sessionId)
    socket.write(line, (error?: Error | null) => {
      // A disconnected client's callbacks must not debit a replacement connection's writes.
      if (this.clients.get(clientId) === client) {
        if (
          !error &&
          carriesSessionOutput &&
          this.pausedAtBySession.has(sessionId) &&
          this.ownsSession(clientId, sessionId)
        ) {
          this.deliveries.credit(sessionId, clientId)
        }
        client.finishWrite(sessionId, bytes)
        this.clients.prune(clientId, client)
        this.refreshSession(sessionId)
      }
      onComplete?.()
    })
  }

  refreshSession(sessionId: string): void {
    if (!this.canUpdateSingleSession) {
      return this.refresh()
    }
    const bytes = measureOwnedSessionBytes(
      this.clients,
      sessionId,
      this.ownsSession,
      this.isDroppable,
      this.unowned
    )
    if (bytes === null) {
      return this.refresh()
    }
    const total = this.lastTotalBytes + (bytes ?? 0) - (this.lastBytesBySession.get(sessionId) ?? 0)
    if (this.pressured ? total <= LOW_WATER_BYTES : total >= HIGH_WATER_BYTES) {
      return this.refresh()
    }
    this.lastTotalBytes = total
    if (bytes === undefined) {
      this.lastBytesBySession.delete(sessionId)
      if (this.recordIncarnation.has(sessionId)) {
        this.reconcileDrainedSession(sessionId)
      }
    } else {
      this.lastBytesBySession.set(sessionId, bytes)
      if (bytes <= this.resumeThreshold && this.pausedAtBySession.has(sessionId)) {
        this.resume(sessionId, 'drained')
      } else if (bytes >= this.pauseThreshold) {
        this.pauseIfNeeded(sessionId)
      }
    }
  }

  private reconcileDrainedSession(sessionId: string): void {
    if (this.pausedAtBySession.has(sessionId)) {
      this.resume(sessionId, 'drained')
      return
    }
    if (this.clients.hasQueuedSessionData(sessionId)) {
      return
    }
    this.stallReleasedSessions.delete(sessionId)
    this.unpausableSessions.delete(sessionId)
    this.dropRecordIfUnused(sessionId)
  }

  private get pauseThreshold(): number {
    return this.pressured ? PRESSURED_SESSION_HIGH_WATER_BYTES : SESSION_HIGH_WATER_BYTES
  }

  private get resumeThreshold(): number {
    return this.pressured ? PRESSURED_SESSION_LOW_WATER_BYTES : SESSION_LOW_WATER_BYTES
  }

  private pauseIfNeeded(sessionId: string): void {
    if (this.recordIncarnation.has(sessionId) || (!this.pressured && this.isDroppable(sessionId))) {
      return
    }
    let incarnation: string | undefined
    const paused = this.setPaused(sessionId, true, (reason) =>
      this.onStall(sessionId, reason, incarnation)
    )
    if (paused === false) {
      this.canUpdateSingleSession = false
      return
    }
    incarnation = this.incarnationOf(sessionId)
    this.recordIncarnation.set(sessionId, incarnation)
    if (paused === 'exited' || paused === 'terminating' || paused === 'detached') {
      this.markUnpausable(sessionId)
    } else {
      this.pausedAtBySession.set(sessionId, Date.now())
    }
  }

  refresh(): void {
    const { bytesBySession, pauseCandidates, accountedSessions, unowned, total } =
      measureDaemonStreamBacklog(
        this.clients,
        this.ownsSession,
        this.isDroppable,
        PRESSURED_SESSION_HIGH_WATER_BYTES
      )
    if (total >= HIGH_WATER_BYTES) {
      this.pressured = true
    } else if (total <= LOW_WATER_BYTES) {
      this.pressured = false
    }

    this.lastBytesBySession = bytesBySession
    this.lastTotalBytes = total
    this.unowned = unowned
    this.canUpdateSingleSession = true
    for (const sessionId of this.pausedAtBySession.keys()) {
      if ((bytesBySession.get(sessionId) ?? 0) <= this.resumeThreshold) {
        this.resume(sessionId, 'drained')
      }
    }
    for (const sessionId of pauseCandidates) {
      if ((bytesBySession.get(sessionId) ?? 0) >= this.pauseThreshold) {
        this.pauseIfNeeded(sessionId)
      }
    }
    // Resume ordinary pausing only after the session has no remaining backlog.
    for (const sessions of [this.stallReleasedSessions, this.unpausableSessions]) {
      for (const sessionId of sessions) {
        if (!accountedSessions.has(sessionId)) {
          sessions.delete(sessionId)
          this.dropRecordIfUnused(sessionId)
        }
      }
    }
  }

  /** Called before a session's PTY output is queued: only a live producer enqueues, so this is when a respawn shows. */
  noteSessionOutput(sessionId: string): void {
    const live = this.recordIncarnation.has(sessionId) ? this.incarnationOf(sessionId) : undefined
    // A late tail queued after the session left the host has no incarnation; only a new producer resets.
    if (live === undefined || this.recordIncarnation.get(sessionId) === live) {
      return
    }
    // Every record belonged to an earlier incarnation: pause, unpausable, keep-tail and credit all go.
    const wasKeepTail = this.stallReleasedSessions.delete(sessionId)
    this.unpausableSessions.delete(sessionId)
    this.forgetPause(sessionId)
    // Only keep-tail changes droppability; anything else would rescan every backlog.
    if (wasKeepTail) {
      this.onDroppabilityChanged(sessionId)
    }
  }

  /** A terminating, exited or viewerless producer is never asked to pause; it is skipped until 'released' or its output drains. */
  private markUnpausable(sessionId: string): void {
    this.unpausableSessions.add(sessionId)
    this.forgetPause(sessionId)
  }

  private forgetPause(sessionId: string): void {
    this.pausedAtBySession.delete(sessionId)
    this.deliveries.forget(sessionId)
    this.dropRecordIfUnused(sessionId)
  }

  private dropRecordIfUnused(sessionId: string): void {
    const records = [this.pausedAtBySession, this.unpausableSessions, this.stallReleasedSessions]
    if (!records.some((record) => record.has(sessionId))) {
      this.recordIncarnation.delete(sessionId)
      if ((this.lastBytesBySession.get(sessionId) ?? 0) >= this.pauseThreshold) {
        this.canUpdateSingleSession = false
      }
    }
  }

  private onStall(sessionId: string, reason: StallReason, incarnation: string | undefined): void {
    // A handler from an earlier incarnation speaks for a producer that no longer holds this id.
    if (
      !this.recordIncarnation.has(sessionId) ||
      this.recordIncarnation.get(sessionId) !== incarnation
    ) {
      return
    }
    if (reason === 'exited' || reason === 'terminating') {
      this.markUnpausable(sessionId)
      return
    }
    if (reason === 'released') {
      // Keep-tail stays: the stalled consumer may still be there, and only a drain proves it isn't.
      this.unpausableSessions.delete(sessionId)
      this.forgetPause(sessionId)
      return
    }
    if (this.deliveries.progressed(sessionId)) {
      // A draining consumer resumes losslessly so the program can read input; the next refresh re-pauses.
      if (this.pausedAtBySession.has(sessionId)) {
        this.resume(
          sessionId,
          reason === 'input' ? 'typed input' : 'timeout watchdog, still draining'
        )
      }
      return
    }
    // Typed input never sheds; a stalled consumer waits for the unchanged 60 s deadline.
    if (reason === 'timeout') {
      this.releaseStalledSession(sessionId)
    }
  }

  /** Release a stalled producer into keep-tail dropping; lost contact does not prove child exit. */
  private releaseStalledSession(sessionId: string): void {
    this.stallReleasedSessions.add(sessionId)
    this.onDroppabilityChanged(sessionId)
    if (this.pausedAtBySession.has(sessionId)) {
      this.resume(sessionId, 'timeout watchdog, consumer stalled')
    }
    this.refreshSession(sessionId)
  }

  isStallReleased(sessionId: string): boolean {
    return this.stallReleasedSessions.has(sessionId)
  }

  clear(clientId?: string): void {
    if (clientId === undefined) {
      // The refresh below drops keep-tail and unpausable records along with their incarnation.
      this.clients.clear()
      this.deliveries.clear()
    } else {
      this.clients.delete(clientId)
      this.deliveries.forgetClient(clientId)
    }
    this.refresh()
  }

  private resume(sessionId: string, reason: string): void {
    const pausedAt = this.pausedAtBySession.get(sessionId)
    this.forgetPause(sessionId)
    this.setPaused(sessionId, false)
    const pausedMs = pausedAt === undefined ? 0 : Date.now() - pausedAt
    const suppressed = this.longPauseLog.admit(pausedMs, reason.startsWith('timeout'))
    if (suppressed === null) {
      return
    }
    this.reportLongPause({
      sessionId,
      pausedMs,
      reason,
      sessionBacklogBytes: this.lastBytesBySession.get(sessionId) ?? 0,
      totalBacklogBytes: this.lastTotalBytes,
      suppressedSinceLast: suppressed
    })
  }
}
