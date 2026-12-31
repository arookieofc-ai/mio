import { expect, it, vi } from 'vitest'
import { resolveHiddenProbeCwd } from '../../lib/hidden-probe-cwd'
import { harness, ids, listing } from './agent-model-catalog-account-list-test-support'
import type { AgentModelCatalogProbe } from './agent-model-catalog-store'

it('a missing CLI reports cliMissing without listing, and a Refresh lists once installed', async () => {
  const { read, resolve, resolveScope, runs, canonicalFingerprint, store } = harness('codex')
  const cwd = resolveHiddenProbeCwd()
  resolve.mockImplementation(async () => ({
    identity: { command: 'codex', cwd },
    missing: true,
    run: async () => {
      throw new Error('a missing CLI must not list')
    }
  }))

  const answer = await read('picker', { sessionId: undefined, waitForListing: true })
  expect(answer).toMatchObject({ origin: 'unknown', unavailable: { reason: 'cliMissing' } })
  expect(store.failure(canonicalFingerprint)?.unavailable).toEqual({ reason: 'cliMissing' })
  expect(store.isListing(canonicalFingerprint)).toBe(false)
  expect(runs).toEqual([])

  const held = await read('picker', { sessionId: undefined, waitForListing: true })
  expect(held).toMatchObject({ origin: 'unknown', unavailable: { reason: 'cliMissing' } })
  expect(store.isListing(canonicalFingerprint)).toBe(false)
  expect(runs).toEqual([])

  resolve.mockImplementation(resolveScope)
  const refreshed = await read('picker', {
    sessionId: undefined,
    waitForListing: true,
    relist: true
  })
  expect(ids(refreshed)).toEqual(['gpt-a', 'gpt-b', 'gpt-c'])
  expect(refreshed.unavailable).toBeUndefined()
  expect(runs).toHaveLength(1)
})

it('an ACP-style missing probe skips listing until a Refresh finds it installed', async () => {
  const cwd = resolveHiddenProbeCwd()
  let listed = 0
  const probeResult = (command: string, missing?: true) => ({
    identity: { command, cwd },
    ...(missing ? { missing } : {}),
    run: async () => {
      listed += 1
      return listing(['m-a', 'm-b'])
    }
  })
  const resolve = vi.fn(async () => probeResult('opencode', true))
  const probe: AgentModelCatalogProbe = Object.assign(async () => listing(['m-a', 'm-b']), {
    resolve
  })
  const { service } = harness('codex', { probes: { opencode: probe } })
  const read = (extra = {}) =>
    service.read({ agent: 'opencode', sessionId: undefined, waitForListing: true, ...extra })

  const answer = await read()
  expect(answer).toMatchObject({ origin: 'unknown', unavailable: { reason: 'cliMissing' } })
  expect(listed).toBe(0)

  resolve.mockImplementation(async () => probeResult('/usr/local/bin/opencode'))
  const refreshed = await read({ relist: true })
  expect(ids(refreshed)).toEqual(['m-a', 'm-b'])
  expect(refreshed.unavailable).toBeUndefined()
  expect(listed).toBe(1)
})
