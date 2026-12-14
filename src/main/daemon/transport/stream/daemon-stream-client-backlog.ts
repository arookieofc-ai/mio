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

export class DaemonStreamClientBacklogs extends Map<string, DaemonStreamClientBacklog> {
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
}

export function measureOwnedSessionBytes(
  clients: ReadonlyMap<string, DaemonStreamClientBacklog>,
  sessionId: string,
  ownsSession: (clientId: string, sessionId: string) => boolean,
  isDroppable: (sessionId: string) => boolean,
  unowned: ReadonlyMap<string, ReadonlySet<string>> | undefined
): number | undefined | null {
  if (unowned) {
    for (const [clientId, sessions] of unowned) {
      for (const prior of sessions) {
        if (prior === sessionId || ownsSession(clientId, prior)) {
          return null
        }
      }
    }
  }
  let bytes: number | undefined
  for (const [clientId, client] of clients) {
    const amount = client.countedBytes(sessionId, isDroppable)
    if (amount === undefined) {
      continue
    }
    if (!ownsSession(clientId, sessionId)) {
      return null
    }
    bytes = (bytes ?? 0) + amount
  }
  return bytes
}

export function measureDaemonStreamBacklog(
  clients: ReadonlyMap<string, DaemonStreamClientBacklog>,
  ownsSession: (clientId: string, sessionId: string) => boolean,
  isDroppable: (sessionId: string) => boolean,
  minimumPauseBytes: number
): {
  accountedSessions: Set<string>
  bytesBySession: Map<string, number>
  pauseCandidates: string[]
  unowned: Map<string, Set<string>> | undefined
  total: number
} {
  const bytesBySession = new Map<string, number>()
  const pauseCandidates: string[] = []
  const accountedSessions = new Set<string>()
  let unowned: Map<string, Set<string>> | undefined
  let total = 0
  for (const [clientId, client] of clients) {
    let unownedSessions: Set<string> | undefined
    const account = (sessionId: string, bytes: number, droppable: boolean): void => {
      accountedSessions.add(sessionId)
      if (droppable) {
        return
      }
      total += bytes
      if (!ownsSession(clientId, sessionId)) {
        if (!unownedSessions) {
          unownedSessions = new Set()
          unowned ??= new Map()
          unowned.set(clientId, unownedSessions)
        }
        unownedSessions.add(sessionId)
        return
      }
      const before = bytesBySession.get(sessionId) ?? 0
      bytesBySession.set(sessionId, before + bytes)
      if (before < minimumPauseBytes && before + bytes >= minimumPauseBytes) {
        pauseCandidates.push(sessionId)
      }
    }
    for (const [sessionId, chars] of client.queuedChars) {
      account(sessionId, 2 * chars, isDroppable(sessionId))
    }
    for (const counts of [client.queuedMetadataBytes, client.pendingWriteBytes]) {
      for (const [sessionId, bytes] of counts) {
        account(sessionId, bytes, false)
      }
    }
  }
  return { accountedSessions, bytesBySession, pauseCandidates, unowned, total }
}
