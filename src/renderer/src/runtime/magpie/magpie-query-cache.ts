import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getMagpieAvailabilityTargetKey } from './magpie-availability'

export const MAGPIE_CACHE_DEFAULT_TTL_MS = 60_000
export const MAGPIE_CACHE_LIVE_TTL_MS = 15_000

const MAX_CACHE_ENTRIES = 256

type CacheEntry = {
  hasValue: boolean
  value: unknown
  updatedAt: number
  inFlight: Promise<unknown> | null
  generation: number
}

const entries = new Map<string, CacheEntry>()
const listenersByKey = new Map<string, Set<() => void>>()

function cacheKey(target: RuntimeClientTarget, sliceKey: string): string {
  return `${getMagpieAvailabilityTargetKey(target)}\0${sliceKey}`
}

function trimEntries(): void {
  while (entries.size > MAX_CACHE_ENTRIES) {
    const oldestKey = entries.keys().next().value
    if (oldestKey === undefined) {
      break
    }
    const oldest = entries.get(oldestKey)
    if (oldest?.inFlight || listenersByKey.has(oldestKey)) {
      // Keep active entries out of the front so inactive slices evict first.
      entries.delete(oldestKey)
      entries.set(oldestKey, oldest!)
      break
    }
    entries.delete(oldestKey)
  }
}

function getOrCreateEntry(key: string): CacheEntry {
  let entry = entries.get(key)
  if (!entry) {
    entry = {
      hasValue: false,
      value: undefined,
      updatedAt: 0,
      inFlight: null,
      generation: 0
    }
    entries.set(key, entry)
    trimEntries()
  }
  return entry
}

function notify(key: string): void {
  const listeners = listenersByKey.get(key)
  if (!listeners) {
    return
  }
  for (const listener of listeners) {
    listener()
  }
}

export function getMagpieCachedValue<T>(target: RuntimeClientTarget, sliceKey: string): T | null {
  const entry = entries.get(cacheKey(target, sliceKey))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: each sliceKey maps to one consistent RPC payload type across callers
  return entry?.hasValue ? (entry.value as T) : null
}

export function isMagpieCacheFresh(
  target: RuntimeClientTarget,
  sliceKey: string,
  ttlMs: number = MAGPIE_CACHE_DEFAULT_TTL_MS
): boolean {
  const entry = entries.get(cacheKey(target, sliceKey))
  if (!entry?.hasValue) {
    return false
  }
  return Date.now() - entry.updatedAt < ttlMs
}

export function setMagpieCachedValue<T>(
  target: RuntimeClientTarget,
  sliceKey: string,
  value: T
): void {
  const key = cacheKey(target, sliceKey)
  const entry = getOrCreateEntry(key)
  entry.hasValue = true
  entry.value = value
  entry.updatedAt = Date.now()
  entry.generation += 1
  // Refresh LRU order.
  entries.delete(key)
  entries.set(key, entry)
  notify(key)
}

export function subscribeMagpieCache(
  target: RuntimeClientTarget,
  sliceKey: string,
  listener: () => void
): () => void {
  const key = cacheKey(target, sliceKey)
  let listeners = listenersByKey.get(key)
  if (!listeners) {
    listeners = new Set()
    listenersByKey.set(key, listeners)
  }
  listeners.add(listener)
  return () => {
    const current = listenersByKey.get(key)
    if (!current) {
      return
    }
    current.delete(listener)
    if (current.size === 0) {
      listenersByKey.delete(key)
    }
  }
}

export function loadMagpieCached<T>(args: {
  target: RuntimeClientTarget
  sliceKey: string
  loader: () => Promise<T>
  ttlMs?: number
  force?: boolean
}): Promise<T> {
  const ttlMs = args.ttlMs ?? MAGPIE_CACHE_DEFAULT_TTL_MS
  const key = cacheKey(args.target, args.sliceKey)
  const entry = getOrCreateEntry(key)
  if (!args.force && entry.hasValue && Date.now() - entry.updatedAt < ttlMs) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: each sliceKey maps to one consistent RPC payload type across callers
    return Promise.resolve(entry.value as T)
  }
  if (!args.force && entry.inFlight) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: in-flight promise was created by a loader for the same sliceKey payload type
    return entry.inFlight as Promise<T>
  }
  const generation = entry.generation + 1
  entry.generation = generation
  const request = args
    .loader()
    .then((value) => {
      if (entry.generation === generation) {
        entry.hasValue = true
        entry.value = value
        entry.updatedAt = Date.now()
        notify(key)
      }
      return value
    })
    .finally(() => {
      if (entry.inFlight === request) {
        entry.inFlight = null
      }
    })
  entry.inFlight = request
  return request
}

export function resetMagpieQueryCacheForTests(): void {
  entries.clear()
  listenersByKey.clear()
}
