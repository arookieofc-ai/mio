import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { MagpieSubscriptionAccount } from '../../../../../shared/magpie/magpie-types'
import {
  mergeMagpieAgentAccounts,
  reconcileMagpieAccountsWithProvider
} from './magpie-account-usage-sync'
import {
  reorderMagpieAgentOrder,
  sortMagpieAccounts,
  sortMagpieAgentGroups
} from './magpie-account-sorting'
import type { MagpieAgentAccountGroup } from './magpie-account-menu-format'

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

describe('reconcileMagpieAccountsWithProvider', () => {
  it('overlays live bucket readings onto the matching Antigravity account and preserves extra windows', () => {
    const accounts: MagpieSubscriptionAccount[] = [
      makeAccount({
        agent: 'antigravity',
        user: 'pro@example.com · Google AI Pro',
        active: true,
        readAt: '2026-12-15T01:00:00.000Z',
        windows: [
          {
            name: 'Gemini · 7 days',
            used: 0,
            remaining: 100,
            resetsAt: null,
            display: null,
            unit: '%'
          },
          {
            name: 'Extra Pool · 30 days',
            used: 20,
            remaining: 80,
            resetsAt: null,
            display: null,
            unit: '%'
          }
        ]
      }),
      makeAccount({
        agent: 'antigravity',
        user: 'ultra@example.com · Google AI Ultra',
        active: false,
        windows: [
          {
            name: 'Gemini · 7 days',
            used: 0,
            remaining: 100,
            resetsAt: null,
            display: null,
            unit: '%'
          }
        ]
      })
    ]

    const liveProvider: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      error: null,
      session: null,
      weekly: null,
      buckets: [
        {
          name: 'Gemini · 7 days',
          group: 'Gemini',
          windowName: 'Weekly',
          usedPercent: 39,
          windowMinutes: 10_080,
          resetsAt: Date.parse('2026-12-21T10:00:00.000Z'),
          resetDescription: null
        },
        {
          name: 'Gemini · 5 hours',
          group: 'Gemini',
          windowName: '5h',
          usedPercent: 65,
          windowMinutes: 300,
          resetsAt: Date.parse('2026-12-15T06:30:00.000Z'),
          resetDescription: null
        }
      ],
      updatedAt: Date.parse('2026-12-15T01:55:00.000Z'),
      usageMetadata: { account: { id: null, email: 'pro@example.com' } }
    }

    const result = reconcileMagpieAccountsWithProvider(accounts, liveProvider)
    expect(result[0]!.windows).toEqual([
      {
        name: 'Gemini · 7 days',
        used: 39,
        remaining: 61,
        resetsAt: '2026-12-21T10:00:00.000Z',
        display: null,
        unit: '%'
      },
      {
        name: 'Gemini · 5 hours',
        used: 65,
        remaining: 35,
        resetsAt: '2026-12-15T06:30:00.000Z',
        display: null,
        unit: '%'
      },
      {
        name: 'Extra Pool · 30 days',
        used: 20,
        remaining: 80,
        resetsAt: null,
        display: null,
        unit: '%'
      }
    ])
    expect(result[1]!.windows[0]!.remaining).toBe(100)
  })

  it('never cross-applies live readings when provider email does not match any Magpie account', () => {
    const accounts: MagpieSubscriptionAccount[] = [
      makeAccount({
        agent: 'codex',
        user: 'active@example.com',
        active: true,
        windows: [
          { name: '5 hours', used: 20, remaining: 80, resetsAt: null, display: null, unit: '%' }
        ]
      })
    ]
    const liveProvider: ProviderRateLimits = {
      provider: 'codex',
      status: 'ok',
      error: null,
      session: {
        usedPercent: 90,
        windowMinutes: 300,
        resetsAt: Date.parse('2026-12-15T06:00:00Z'),
        resetDescription: null
      },
      weekly: null,
      updatedAt: Date.parse('2026-12-15T02:00:00.000Z'),
      usageMetadata: { account: { id: null, email: 'other@example.com' } }
    }

    const result = reconcileMagpieAccountsWithProvider(accounts, liveProvider)
    expect(result[0]!.windows[0]!.remaining).toBe(80)
  })

  it('keeps strictly newer Magpie readings that already carry reset timestamps', () => {
    const accounts: MagpieSubscriptionAccount[] = [
      makeAccount({
        agent: 'codex',
        user: 'active@example.com',
        active: true,
        readAt: '2026-12-15T02:05:00.000Z',
        windows: [
          {
            name: '5 hours',
            used: 15,
            remaining: 85,
            resetsAt: '2026-12-15T07:00:00.000Z',
            display: null,
            unit: '%'
          }
        ]
      })
    ]
    const staleProvider: ProviderRateLimits = {
      provider: 'codex',
      status: 'ok',
      error: null,
      session: {
        usedPercent: 74,
        windowMinutes: 300,
        resetsAt: Date.parse('2026-12-15T06:00:00Z'),
        resetDescription: null
      },
      weekly: null,
      updatedAt: Date.parse('2026-12-15T02:00:00.000Z'),
      usageMetadata: { account: { id: null, email: 'active@example.com' } }
    }

    const result = reconcileMagpieAccountsWithProvider(accounts, staleProvider)
    expect(result[0]!.windows[0]!.remaining).toBe(85)
  })

  it('splices refreshed per-agent accounts back at their original position', () => {
    const existing = [
      makeAccount({ agent: 'claude', user: 'c1@example.com' }),
      makeAccount({ agent: 'codex', user: 'x1@example.com' }),
      makeAccount({ agent: 'gemini', user: 'g1@example.com' })
    ]
    const refreshed = [
      makeAccount({ agent: 'codex', user: 'x1@example.com', active: true }),
      makeAccount({ agent: 'codex', user: 'x2@example.com' })
    ]
    const merged = mergeMagpieAgentAccounts(existing, 'codex', refreshed)
    expect(merged.map((a) => `${a.agent}:${a.user}`)).toEqual([
      'claude:c1@example.com',
      'codex:x1@example.com',
      'codex:x2@example.com',
      'gemini:g1@example.com'
    ])
  })
})

describe('magpie account and roster sorting', () => {
  const now = Date.parse('2026-12-15T02:00:00.000Z')

  it('treats expired 0% windows as refreshed when sorting by remaining headroom', () => {
    const expiredZero = makeAccount({
      agent: 'codex',
      user: 'expired@example.com',
      windows: [
        {
          name: '5 hours',
          used: 100,
          remaining: 0,
          resetsAt: '2026-12-15T01:30:00.000Z',
          display: null,
          unit: '%'
        }
      ]
    })
    const halfLeft = makeAccount({
      agent: 'codex',
      user: 'half@example.com',
      windows: [
        {
          name: '5 hours',
          used: 50,
          remaining: 50,
          resetsAt: '2026-12-15T05:00:00.000Z',
          display: null,
          unit: '%'
        }
      ]
    })
    const sorted = sortMagpieAccounts([halfLeft, expiredZero], 'remaining-desc', now)
    expect(sorted.map((a) => a.user)).toEqual(['expired@example.com', 'half@example.com'])
  })

  it('sorts roster groups by manual order and reorders cleanly', () => {
    const mkGroup = (agent: string, displayName: string): MagpieAgentAccountGroup => {
      const account = makeAccount({ agent, user: `${agent}@example.com`, active: true })
      return { agent, displayName, activeAccount: account, accounts: [account] }
    }
    const groups = [
      mkGroup('copilot', 'Copilot'),
      mkGroup('devin', 'Devin'),
      mkGroup('wb', 'WorkBuddy')
    ]
    const reorderedIds = reorderMagpieAgentOrder(['copilot', 'devin', 'wb'], 'wb', 'copilot')
    expect(reorderedIds).toEqual(['wb', 'copilot', 'devin'])

    const sorted = sortMagpieAgentGroups(groups, 'manual', reorderedIds, now)
    expect(sorted.map((g) => g.agent)).toEqual(['wb', 'copilot', 'devin'])
  })
})
