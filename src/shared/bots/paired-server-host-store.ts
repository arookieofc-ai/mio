// Shared external store for per-host paired-server reads: single-flight dedup, stale TTL, and subscriptions.
import type { PairedServerHostRead } from './paired-server-host-match'

export const PAIRED_SERVER_HOST_STALE_MS = 60_000

export type PairedServerHostStoreEntry<Meta = undefined> = {
  read: PairedServerHostRead
  at: number
  complete: boolean
  meta?: Meta
}

export type PairedServerHostReadOutput<Meta = undefined> = {
  read: PairedServerHostRead
  complete?: boolean
  meta?: Meta
}

type ReadHostFn<Meta> = (
  kept: PairedServerHostStoreEntry<Meta> | undefined,
  isWanted: () => boolean
) => Promise<PairedServerHostReadOutput<Meta> | undefined>

type RequestOptions = { fresh?: boolean; wanted?: () => boolean; flightKey?: string }
type Flight<Meta> = {
  promise: Promise<void>
  consumers: (() => boolean)[]
  flightKey?: string
  published: boolean
  retry?: ReadHostFn<Meta>
  next?: Promise<void>
  pruneIfUnused: boolean
  refresh?: { readHost: ReadHostFn<Meta>; consumers: (() => boolean)[] }
}

export type PairedServerHostStore<HostKey extends string, Meta = undefined> = {
  request(hostKey: HostKey, readHost: ReadHostFn<Meta>, options?: RequestOptions): Promise<void>
  getEntry(hostKey: HostKey): PairedServerHostStoreEntry<Meta> | undefined
  deleteEntry(hostKey: HostKey): boolean
  prune(keepKeys: ReadonlySet<HostKey>): number
  getSnapshot(): ReadonlyMap<HostKey, PairedServerHostRead>
  subscribe(listener: () => void): () => void
}

export function createPairedServerHostStore<HostKey extends string, Meta = undefined>(
  options: {
    staleMs?: number
    canRead?: (hostKey: HostKey) => boolean
    isFresh?: (entry: PairedServerHostStoreEntry<Meta>, now: number) => boolean
    onError?: (hostKey: HostKey, error: unknown) => void
    now?: () => number
  } = {}
): PairedServerHostStore<HostKey, Meta> {
  const staleMs = options.staleMs ?? PAIRED_SERVER_HOST_STALE_MS
  const now = options.now ?? Date.now
  const isFresh = options.isFresh ?? ((entry, ts) => entry.complete && ts - entry.at < staleMs)

  const entries = new Map<
    HostKey,
    { entry: PairedServerHostStoreEntry<Meta>; flightKey?: string }
  >()
  const reading = new Map<HostKey, Flight<Meta>>()
  const listeners = new Set<() => void>()
  let snapshot: ReadonlyMap<HostKey, PairedServerHostRead> | undefined

  function publish(): void {
    snapshot = undefined
    for (const listener of listeners) {
      listener()
    }
  }

  function deleteEntry(hostKey: HostKey): boolean {
    reading.delete(hostKey)
    const removed = entries.delete(hostKey)
    if (removed) {
      publish()
    }
    return removed
  }

  function request(
    hostKey: HostKey,
    readHost: ReadHostFn<Meta>,
    { fresh = false, wanted = () => true, flightKey }: RequestOptions = {}
  ): Promise<void> {
    if (options.canRead?.(hostKey) === false || !wanted()) {
      return Promise.resolve()
    }
    const active = reading.get(hostKey)
    if (active && active.flightKey === flightKey) {
      active.consumers.push(wanted)
      active.pruneIfUnused = false
      if (fresh) {
        active.refresh ??= { readHost, consumers: [] }
        active.refresh.consumers.push(wanted)
      }
      active.retry ??= readHost
      return active.promise.then(() => (fresh || !active.published ? active.next : undefined))
    }
    const cached = entries.get(hostKey)
    const entry = cached?.flightKey === flightKey ? cached?.entry : undefined
    if (!active && !fresh && entry && isFresh(entry, now())) {
      return Promise.resolve()
    }
    const flight: Flight<Meta> = {
      promise: Promise.resolve(),
      flightKey,
      consumers: [wanted],
      published: false,
      pruneIfUnused: false
    }
    reading.set(hostKey, flight)
    const anyWanted = () =>
      reading.get(hostKey) === flight && flight.consumers.some((check) => check())
    async function read(): Promise<void> {
      try {
        const output = await readHost(entry, anyWanted)
        if (output && anyWanted()) {
          const updated = {
            read: output.read,
            at: now(),
            complete: output.complete ?? true,
            meta: output.meta
          }
          entries.set(hostKey, { entry: updated, flightKey })
          flight.published = true
          publish()
        }
      } catch (error) {
        options.onError?.(hostKey, error)
      }
      if (reading.get(hostKey) !== flight) {
        return
      }
      reading.delete(hostKey)
      const refresh = flight.refresh
      if (refresh && refresh.consumers.some((check) => check())) {
        const stillWanted = () => refresh.consumers.some((check) => check())
        flight.next = request(hostKey, refresh.readHost, {
          fresh: true,
          wanted: stillWanted,
          flightKey
        })
      } else if (!flight.published && flight.retry && !flight.pruneIfUnused) {
        const waiting = flight.consumers.slice(1)
        const stillWanted = () => waiting.some((check) => check())
        flight.next = request(hostKey, flight.retry, { wanted: stillWanted, flightKey })
      } else if (!flight.published && flight.pruneIfUnused) {
        deleteEntry(hostKey)
      }
    }
    if (cached && !entry) {
      entries.delete(hostKey)
      publish()
    }
    flight.promise = read()
    return flight.promise
  }

  return {
    request,
    getEntry: (hostKey) => entries.get(hostKey)?.entry,
    deleteEntry,
    prune(keepKeys) {
      let removed = 0
      for (const [key, flight] of reading) {
        flight.pruneIfUnused = !keepKeys.has(key)
      }
      for (const key of entries.keys()) {
        if (!keepKeys.has(key) && !reading.has(key)) {
          entries.delete(key)
          removed += 1
        }
      }
      if (removed > 0) {
        publish()
      }
      return removed
    },
    getSnapshot() {
      snapshot ??= new Map([...entries].map(([id, kept]) => [id, kept.entry.read]))
      return snapshot
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
