import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../agent-usage/rate-limits/rate-limit-types'
import {
  selectAutomaticAccount,
  type AutomaticAccountCandidate
} from './automatic-account-selection'

const now = 1_000_000

function usage(
  accountId: string,
  usedPercent: number,
  resetsAt: number | null,
  updatedAt = now
): ProviderRateLimits {
  return {
    provider: accountId === 'claude' ? 'claude' : 'codex',
    session: { usedPercent, windowMinutes: 300, resetsAt, resetDescription: null },
    weekly: null,
    updatedAt,
    error: null,
    status: 'ok'
  }
}

function candidate(
  accountId: string,
  rateLimits: ProviderRateLimits | null,
  overrides: Partial<AutomaticAccountCandidate> = {}
): AutomaticAccountCandidate {
  return {
    accountId,
    status: 'ready',
    rateLimits,
    updatedAt: rateLimits?.updatedAt ?? 0,
    ...overrides
  }
}

describe('selectAutomaticAccount', () => {
  it('chooses the account with the most remaining quota', () => {
    const result = selectAutomaticAccount(
      [
        candidate('low', usage('codex', 75, now + 20_000), { stableOrder: 0 }),
        candidate('high', usage('codex', 20, now + 40_000), { stableOrder: 1 })
      ],
      now
    )

    expect(result.accountId).toBe('high')
    expect(result.reason).toBe('highest-remaining')
  })

  it('uses the earliest reset when remaining quota is equal', () => {
    const result = selectAutomaticAccount(
      [
        candidate('late', usage('codex', 20, now + 40_000), { stableOrder: 0 }),
        candidate('soon', usage('codex', 20, now + 10_000), { stableOrder: 1 })
      ],
      now
    )

    expect(result.accountId).toBe('soon')
    expect(result.reason).toBe('earliest-reset')
  })

  it('skips exhausted and API accounts', () => {
    const result = selectAutomaticAccount(
      [
        candidate('spent', usage('codex', 100, now + 10_000)),
        candidate('api', usage('codex', 1, now + 10_000), { apiAccount: true }),
        candidate('ready', usage('codex', 10, now + 10_000))
      ],
      now
    )

    expect(result.accountId).toBe('ready')
    expect(result.candidates.find((entry) => entry.accountId === 'spent')?.reason).toBe(
      'quota-exhausted'
    )
    expect(result.candidates.find((entry) => entry.accountId === 'api')?.reason).toBe('api-account')
  })

  it('keeps the selected healthy account when every quota reading is unknown', () => {
    const result = selectAutomaticAccount(
      [
        candidate('first', null, { stableOrder: 0 }),
        candidate('current', null, { stableOrder: 1, currentlySelected: true })
      ],
      now
    )

    expect(result.accountId).toBe('current')
    expect(result.reason).toBe('fallback-unknown-usage')
  })
})
