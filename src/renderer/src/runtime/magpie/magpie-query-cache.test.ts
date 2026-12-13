import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getMagpieCachedValue,
  isMagpieCacheFresh,
  loadMagpieCached,
  resetMagpieQueryCacheForTests,
  setMagpieCachedValue,
  subscribeMagpieCache
} from './magpie-query-cache'

const LOCAL = { kind: 'local' } as const
const REMOTE = { kind: 'environment', environmentId: 'env-1' } as const

describe('magpie-query-cache', () => {
  afterEach(() => {
    resetMagpieQueryCacheForTests()
    vi.useRealTimers()
  })

  it('reuses fresh cached values and deduplicates concurrent in-flight loads', async () => {
    let resolveLoad: ((value: string[]) => void) | null = null
    const loader = vi.fn(
      () =>
        new Promise<string[]>((resolve) => {
          resolveLoad = resolve
        })
    )

    const first = loadMagpieCached({ target: LOCAL, sliceKey: 'accounts', loader, ttlMs: 60_000 })
    const second = loadMagpieCached({ target: LOCAL, sliceKey: 'accounts', loader, ttlMs: 60_000 })
    expect(loader).toHaveBeenCalledTimes(1)

    resolveLoad!(['alice'])
    expect(await Promise.all([first, second])).toEqual([['alice'], ['alice']])
    expect(getMagpieCachedValue<string[]>(LOCAL, 'accounts')).toEqual(['alice'])
    expect(isMagpieCacheFresh(LOCAL, 'accounts', 60_000)).toBe(true)

    const third = await loadMagpieCached({
      target: LOCAL,
      sliceKey: 'accounts',
      loader,
      ttlMs: 60_000
    })
    expect(third).toEqual(['alice'])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('isolates cache entries per runtime target and refetches after TTL expiry or force', async () => {
    vi.useFakeTimers()
    const localLoader = vi.fn().mockResolvedValueOnce('local-v1').mockResolvedValueOnce('local-v2')
    const remoteLoader = vi.fn().mockResolvedValueOnce('remote-v1')

    expect(
      await loadMagpieCached({
        target: LOCAL,
        sliceKey: 'status',
        loader: localLoader,
        ttlMs: 1000
      })
    ).toBe('local-v1')
    expect(
      await loadMagpieCached({
        target: REMOTE,
        sliceKey: 'status',
        loader: remoteLoader,
        ttlMs: 1000
      })
    ).toBe('remote-v1')

    vi.advanceTimersByTime(1001)
    expect(isMagpieCacheFresh(LOCAL, 'status', 1000)).toBe(false)
    expect(
      await loadMagpieCached({
        target: LOCAL,
        sliceKey: 'status',
        loader: localLoader,
        ttlMs: 1000
      })
    ).toBe('local-v2')
    expect(localLoader).toHaveBeenCalledTimes(2)
  })

  it('notifies subscribers on cache writes and prevents stale loads from overwriting newer mutations', async () => {
    let resolveSlow: ((value: string) => void) | null = null
    const listener = vi.fn()
    const unsubscribe = subscribeMagpieCache(LOCAL, 'accounts', listener)

    const slowLoad = loadMagpieCached({
      target: LOCAL,
      sliceKey: 'accounts',
      loader: () =>
        new Promise<string>((resolve) => {
          resolveSlow = resolve
        })
    })
    setMagpieCachedValue(LOCAL, 'accounts', 'mutated-value')
    expect(listener).toHaveBeenCalledTimes(1)

    resolveSlow!('stale-value')
    await slowLoad
    expect(getMagpieCachedValue<string>(LOCAL, 'accounts')).toBe('mutated-value')
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })
})
