import type { DaemonStreamDataBatcherOptions } from './daemon-stream-data-batcher-options'
import { STREAM_ENTRY_OVERHEAD_BYTES } from './daemon-stream-entry-accounting'

function syncSessionCount(
  target: Map<string, number>,
  source: ReadonlyMap<string, number>,
  sessionId: string
): void {
  const value = source.get(sessionId)
  if (value === undefined) {
    target.delete(sessionId)
  } else {
    target.set(sessionId, value)
  }
}

function onlyContainsSession(counts: ReadonlyMap<string, number>, sessionId: string): boolean {
  return counts.size === 0 || (counts.size === 1 && counts.has(sessionId))
}

class DaemonStreamClientBacklog {
  private queuedSource?: ReadonlyMap<string, number>
  queuedChars = new Map<string, number>()
  queuedMetadataBytes = new Map<string, number>()
  readonly pendingWriteBytes = new Map<string, number>()

  get empty(): boolean {
    return (
      this.queuedChars.size === 0 &&
      this.queuedMetadataBytes.size === 0 &&
      this.pendingWriteBytes.size === 0
    )
  }

  beginWrite(sessionId: string, line: string | Buffer): number {
    const bytes =
      (typeof line === 'string' ? Buffer.byteLength(line) : line.length) +
      STREAM_ENTRY_OVERHEAD_BYTES
    this.pendingWriteBytes.set(sessionId, (this.pendingWriteBytes.get(sessionId) ?? 0) + bytes)
    return bytes
  }

  finishWrite(sessionId: string, bytes: number): void {
    const remaining = (this.pendingWriteBytes.get(sessionId) ?? 0) - bytes
    if (remaining > 0) {
      this.pendingWriteBytes.set(sessionId, remaining)
    } else {
      this.pendingWriteBytes.delete(sessionId)
    }
  }

  countedBytes(sessionId: string, isDroppable: (sessionId: string) => boolean): number | undefined {
    const chars = this.queuedChars.get(sessionId)
    const metadata = this.queuedMetadataBytes.get(sessionId)
    const pending = this.pendingWriteBytes.get(sessionId)
    if (chars === undefined || isDroppable(sessionId)) {
      return metadata === undefined && pending === undefined
        ? undefined
        : (metadata ?? 0) + (pending ?? 0)
    }
    return 2 * chars + (metadata ?? 0) + (pending ?? 0)
  }

  syncQueued(
    queuedChars: ReadonlyMap<string, number>,
    queuedMetadataBytes: ReadonlyMap<string, number>,
    changedSessionId?: string
  ): string | undefined {
    const sameBatch = this.queuedSource === queuedChars
    this.queuedSource = queuedChars
    if (
      changedSessionId === undefined ||
      (!sameBatch &&
        (this.queuedChars.size !== 0 ||
          this.queuedMetadataBytes.size !== 0 ||
          !onlyContainsSession(queuedChars, changedSessionId) ||
          !onlyContainsSession(queuedMetadataBytes, changedSessionId)))
    ) {
      this.queuedChars = new Map(queuedChars)
      this.queuedMetadataBytes = new Map(queuedMetadataBytes)
      return undefined
    }
    syncSessionCount(this.queuedChars, queuedChars, changedSessionId)
    syncSessionCount(this.queuedMetadataBytes, queuedMetadataBytes, changedSessionId)
    return changedSessionId
  }
}

type UnownedSessions = Map<string, Map<string, number>>

export class DaemonStreamClientBacklogs extends Map<string, DaemonStreamClientBacklog> {
  bytesBySession = new Map<string, number>()
  total = 0
  private unowned?: UnownedSessions
  private revision?: number

  constructor(
    private readonly ownsSession: (clientId: string, sessionId: string) => boolean,
    private readonly isDroppable: (sessionId: string) => boolean,
    private readonly attachmentChange?: DaemonStreamDataBatcherOptions['attachmentChange']
  ) {
    super()
  }

  getOrCreate(clientId: string): DaemonStreamClientBacklog {
    let client = this.get(clientId)
    if (!client) {
      client = new DaemonStreamClientBacklog()
      this.set(clientId, client)
    }
    return client
  }

  prune(clientId: string, client: DaemonStreamClientBacklog): void {
    if (client.empty) {
      this.delete(clientId)
    }
  }

  hasQueuedSessionData(sessionId: string): boolean {
    for (const client of this.values()) {
      if (client.queuedChars.has(sessionId)) {
        return true
      }
    }
    return false
  }

  measureSession(sessionId: string, canTransfer: boolean): number | undefined | null {
    const change = this.unowned && this.attachmentChange?.()
    const current =
      change !== undefined &&
      this.revision !== undefined &&
      (change.revision === this.revision ||
        (change.revision === this.revision + 1 && change.sessionId === sessionId))
    let delta = 0
    if (this.unowned && !current && this.needsRecount(sessionId, this.unowned)) {
      return null
    }
    if (this.unowned && current) {
      for (const [clientId, sessions] of this.unowned) {
        const prior = sessions.get(sessionId)
        if (prior === undefined) {
          continue
        }
        if (!canTransfer) {
          return null
        }
        delta -= prior
        sessions.delete(sessionId)
        if (sessions.size === 0) {
          this.unowned.delete(clientId)
        }
      }
      this.revision = change.revision
    }
    let bytes: number | undefined
    for (const [clientId, client] of this) {
      const amount = client.countedBytes(sessionId, this.isDroppable)
      if (amount === undefined) {
        continue
      }
      if (this.ownsSession(clientId, sessionId)) {
        bytes = (bytes ?? 0) + amount
        continue
      }
      if (!current || !canTransfer || !this.unowned) {
        return null
      }
      let sessions = this.unowned.get(clientId)
      if (!sessions) {
        sessions = new Map()
        this.unowned.set(clientId, sessions)
      }
      sessions.set(sessionId, amount)
      delta += amount
    }
    if (this.unowned?.size === 0) {
      this.unowned = undefined
    }
    this.total += delta + (bytes ?? 0) - (this.bytesBySession.get(sessionId) ?? 0)
    if (bytes === undefined) {
      this.bytesBySession.delete(sessionId)
    } else {
      this.bytesBySession.set(sessionId, bytes)
    }
    return bytes
  }

  private needsRecount(sessionId: string, unowned: UnownedSessions): boolean {
    for (const [clientId, sessions] of unowned) {
      for (const prior of sessions.keys()) {
        if (prior === sessionId || this.ownsSession(clientId, prior)) {
          return true
        }
      }
    }
    return false
  }

  measureAll(
    minimumPauseBytes: number,
    trackSessions: boolean
  ): {
    accountedSessions: Set<string> | undefined
    bytesBySession: Map<string, number>
    pauseCandidates: string[]
    total: number
  } {
    const revision = this.attachmentChange?.()?.revision
    const bytesBySession = new Map<string, number>()
    const pauseCandidates: string[] = []
    const accountedSessions = trackSessions ? new Set<string>() : undefined
    let unowned: UnownedSessions | undefined
    let total = 0
    for (const [clientId, client] of this) {
      let unownedSessions: Map<string, number> | undefined
      const account = (sessionId: string, bytes: number, droppable: boolean): void => {
        accountedSessions?.add(sessionId)
        if (droppable) {
          return
        }
        total += bytes
        if (!this.ownsSession(clientId, sessionId)) {
          if (!unownedSessions) {
            unownedSessions = new Map()
            unowned ??= new Map()
            unowned.set(clientId, unownedSessions)
          }
          unownedSessions.set(sessionId, (unownedSessions.get(sessionId) ?? 0) + bytes)
          return
        }
        const before = bytesBySession.get(sessionId) ?? 0
        bytesBySession.set(sessionId, before + bytes)
        if (before < minimumPauseBytes && before + bytes >= minimumPauseBytes) {
          pauseCandidates.push(sessionId)
        }
      }
      for (const [sessionId, chars] of client.queuedChars) {
        account(sessionId, 2 * chars, this.isDroppable(sessionId))
      }
      for (const counts of [client.queuedMetadataBytes, client.pendingWriteBytes]) {
        for (const [sessionId, bytes] of counts) {
          account(sessionId, bytes, false)
        }
      }
    }
    this.bytesBySession = bytesBySession
    this.total = total
    this.unowned = unowned
    this.revision = revision
    return { accountedSessions, bytesBySession, pauseCandidates, total }
  }
}
