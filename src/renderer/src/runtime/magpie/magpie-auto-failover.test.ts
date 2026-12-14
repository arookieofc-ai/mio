import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MagpieSubscriptionAccount } from '../../../../shared/magpie/magpie-types'

const { callRuntimeRpcMock, toastInfoMock } = vi.hoisted(() => ({
  callRuntimeRpcMock: vi.fn(),
  toastInfoMock: vi.fn()
}))

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: callRuntimeRpcMock
}))

vi.mock('sonner', () => ({
  toast: {
    info: toastInfoMock,
    success: vi.fn(),
    error: vi.fn()
  }
}))

import {
  resetMagpieAutoFailoverStateForTests,
  selectMagpieFailoverCandidate,
  setMagpieAutoFailoverEnabled,
  tryMagpieAutoFailover
} from './magpie-auto-failover'

function makeAccount(
  overrides: Partial<MagpieSubscriptionAccount> & Pick<MagpieSubscriptionAccount, 'agent' | 'user'>
): MagpieSubscriptionAccount {
  return {
    active: false,
    on: true,
    plan: null,
    windows: [],
    readAt: null,
    ...overrides
  }
}

describe('selectMagpieFailoverCandidate', () => {
  const now = Date.parse('2026-12-15T02:00:00.000Z')
  const futureReset = '2026-12-15T06:00:00.000Z'
  const pastReset = '2026-12-15T01:00:00.000Z'

  it('ignores stale 0% windows whose reset timestamp already passed', () => {
    const accounts = [
      makeAccount({
        agent: 'codex',
        user: 'a@example.com',
        active: true,
        windows: [
          {
            name: '5 hours',
            used: 100,
            remaining: 0,
            resetsAt: pastReset,
            display: null,
            unit: '%'
          }
        ]
      }),
      makeAccount({
        agent: 'codex',
        user: 'b@example.com',
        windows: [
          {
            name: '5 hours',
            used: 10,
            remaining: 90,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      })
    ]
    expect(selectMagpieFailoverCandidate({ accounts, agent: 'codex', now })).toBeNull()
  })

  it('avoids proactive multi-pool switch that trades a healthy pool for 0%', () => {
    const accounts = [
      makeAccount({
        agent: 'antigravity',
        user: 'pro@example.com',
        active: true,
        windows: [
          {
            name: 'Gemini · 5 hours',
            used: 100,
            remaining: 0,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          },
          {
            name: 'Claude/GPT · 5 hours',
            used: 20,
            remaining: 80,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      }),
      makeAccount({
        agent: 'antigravity',
        user: 'partial@example.com',
        windows: [
          {
            name: 'Gemini · 5 hours',
            used: 10,
            remaining: 90,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          },
          {
            name: 'Claude/GPT · 5 hours',
            used: 100,
            remaining: 0,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      })
    ]
    // Proactive check declines trading Claude/GPT 80% -> 0%
    expect(selectMagpieFailoverCandidate({ accounts, agent: 'antigravity', now })).toBeNull()
    // Reactive chat cut (`forceActiveExhausted`) still allows switching to the healthier Gemini pool
    const forced = selectMagpieFailoverCandidate({
      accounts,
      agent: 'antigravity',
      now,
      forceActiveExhausted: true
    })
    expect(forced?.candidate.user).toBe('partial@example.com')
  })

  it('picks the healthiest enabled sibling and skips disabled accounts', () => {
    const accounts = [
      makeAccount({
        agent: 'codex',
        user: 'exhausted@example.com',
        active: true,
        windows: [
          {
            name: '5 hours',
            used: 100,
            remaining: 0,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      }),
      makeAccount({
        agent: 'codex',
        user: 'disabled@example.com',
        on: false,
        windows: [
          {
            name: '5 hours',
            used: 0,
            remaining: 100,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      }),
      makeAccount({
        agent: 'codex',
        user: 'mid@example.com',
        windows: [
          {
            name: '5 hours',
            used: 60,
            remaining: 40,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      }),
      makeAccount({
        agent: 'codex',
        user: 'best@example.com',
        windows: [
          {
            name: '5 hours',
            used: 15,
            remaining: 85,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      })
    ]
    const picked = selectMagpieFailoverCandidate({ accounts, agent: 'codex', now })
    expect(picked?.candidate.user).toBe('best@example.com')
  })
})

describe('tryMagpieAutoFailover concurrency and cooldown invariants', () => {
  const now = Date.parse('2026-12-15T02:00:00.000Z')
  const futureReset = '2026-12-15T06:00:00.000Z'

  beforeEach(() => {
    resetMagpieAutoFailoverStateForTests()
    setMagpieAutoFailoverEnabled(true)
    callRuntimeRpcMock.mockReset()
    toastInfoMock.mockReset()
  })

  afterEach(() => {
    resetMagpieAutoFailoverStateForTests()
  })

  it('coalesces simultaneous failover triggers for the same agent into one RPC call', async () => {
    const accounts = [
      makeAccount({
        agent: 'antigravity',
        user: 'pro@example.com · Pro',
        active: true,
        windows: [
          {
            name: 'Gemini · 5 hours',
            used: 100,
            remaining: 0,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      }),
      makeAccount({
        agent: 'antigravity',
        user: 'ultra@example.com · Ultra',
        active: false,
        windows: [
          {
            name: 'Gemini · 5 hours',
            used: 5,
            remaining: 95,
            resetsAt: futureReset,
            display: null,
            unit: '%'
          }
        ]
      })
    ]
    const switchedAccounts = [
      { ...accounts[0]!, active: false },
      { ...accounts[1]!, active: true }
    ]

    let resolveRpc!: (value: { accounts: MagpieSubscriptionAccount[] }) => void
    callRuntimeRpcMock.mockImplementation(
      () =>
        new Promise<{ accounts: MagpieSubscriptionAccount[] }>((resolve) => {
          resolveRpc = resolve
        })
    )

    const p1 = tryMagpieAutoFailover({
      target: { kind: 'local' },
      agent: 'antigravity',
      accounts,
      forceActiveExhausted: true,
      chatContinuing: true,
      now
    })
    const p2 = tryMagpieAutoFailover({
      target: { kind: 'local' },
      agent: 'antigravity',
      accounts,
      forceActiveExhausted: true,
      chatContinuing: true,
      now
    })

    resolveRpc({ accounts: switchedAccounts })
    const [r1, r2] = await Promise.all([p1, p2])

    expect(callRuntimeRpcMock).toHaveBeenCalledTimes(1)
    expect(callRuntimeRpcMock).toHaveBeenCalledWith({ kind: 'local' }, 'magpie.switchAccount', {
      agent: 'antigravity',
      target: 'ultra@example.com'
    })
    expect(r1.switched).toBe(true)
    expect(r2.switched).toBe(true)
    expect(toastInfoMock).toHaveBeenCalledTimes(1)

    // Subsequent failover attempt must not ping-pong back to pro@example.com while suppressed.
    const r3 = await tryMagpieAutoFailover({
      target: { kind: 'local' },
      agent: 'antigravity',
      accounts: switchedAccounts,
      forceActiveExhausted: true,
      now: now + 120_000
    })
    expect(r3.switched).toBe(false)
    expect(callRuntimeRpcMock).toHaveBeenCalledTimes(1)
  })
})
