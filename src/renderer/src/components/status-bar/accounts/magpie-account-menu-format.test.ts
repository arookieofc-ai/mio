import { describe, expect, it } from 'vitest'
import {
  filterMagpieAccountsForAgent,
  formatMagpieAgentDisplayName,
  formatMagpieWindowSummary,
  getMagpieWindowUsedPercent,
  groupMagpieAccountsByAgent,
  parseMagpieAccountDisplay
} from './magpie-account-menu-format'
import type { MagpieSubscriptionAccount } from '../../../../../shared/magpie/magpie-types'

const SAMPLE_ACCOUNTS: MagpieSubscriptionAccount[] = [
  {
    agent: 'claude',
    user: 'alice@example.com · Acme Team',
    plan: 'Max',
    active: true,
    on: true,
    windows: [
      { name: '5h', used: 42, remaining: 58, resetsAt: null, display: null, unit: '%' },
      { name: '7d', used: 18, remaining: 82, resetsAt: null, display: null, unit: '%' },
      { name: 'extra', used: 5, remaining: 95, resetsAt: null, display: null, unit: '%' }
    ],
    readAt: null
  },
  {
    agent: 'codex',
    user: 'bob@example.com',
    plan: 'Plus',
    active: false,
    on: true,
    windows: [{ name: '5h', used: null, remaining: 75, resetsAt: null, display: null, unit: '%' }],
    readAt: null
  }
]

describe('magpie-account-menu-format', () => {
  it('filters subscription accounts case-insensitively by agent', () => {
    expect(filterMagpieAccountsForAgent(SAMPLE_ACCOUNTS, 'Claude')).toHaveLength(1)
    expect(filterMagpieAccountsForAgent(SAMPLE_ACCOUNTS, 'codex')[0]?.user).toBe('bob@example.com')
    expect(filterMagpieAccountsForAgent(SAMPLE_ACCOUNTS, 'gemini')).toHaveLength(0)
  })

  it('splits composite Magpie user strings into switch target, label, and detail', () => {
    expect(parseMagpieAccountDisplay(SAMPLE_ACCOUNTS[0])).toEqual({
      target: 'alice@example.com',
      label: 'alice@example.com',
      detail: 'Acme Team · Max'
    })
    expect(
      parseMagpieAccountDisplay({
        user: 'alice@example.com · Pro',
        plan: 'pro'
      })
    ).toEqual({
      target: 'alice@example.com',
      label: 'alice@example.com',
      detail: 'Pro'
    })
  })

  it('formats up to two quota windows for used vs remaining percentage display modes', () => {
    expect(formatMagpieWindowSummary(SAMPLE_ACCOUNTS[0].windows, 'used')).toBe('5h 42% · 7d 18%')
    expect(formatMagpieWindowSummary(SAMPLE_ACCOUNTS[0].windows, 'remaining')).toBe(
      '5h 58% · 7d 82%'
    )
    expect(formatMagpieWindowSummary(SAMPLE_ACCOUNTS[1].windows, 'used')).toBe('5h 25%')
    expect(formatMagpieWindowSummary([], 'used')).toBeNull()
  })

  it('matches agy-acp and agy-cli accounts under antigravity and groups unrepresented agents', () => {
    const accounts: MagpieSubscriptionAccount[] = [
      ...SAMPLE_ACCOUNTS,
      {
        agent: 'agy-acp',
        user: 'ag1@example.com',
        plan: 'Google AI Pro',
        active: true,
        on: true,
        windows: [
          {
            name: 'Gemini · 7 days',
            used: 2,
            remaining: 98,
            resetsAt: null,
            display: null,
            unit: null
          }
        ],
        readAt: null
      },
      {
        agent: 'devin',
        user: 'devin@example.com · Team A',
        plan: null,
        active: false,
        on: true,
        windows: [],
        readAt: null
      },
      {
        agent: 'devin',
        user: 'devin2@example.com · Team B',
        plan: null,
        active: true,
        on: true,
        windows: [
          { name: '7 days', used: null, remaining: 70, resetsAt: null, display: null, unit: null }
        ],
        readAt: null
      }
    ]

    expect(filterMagpieAccountsForAgent(accounts, 'antigravity')).toHaveLength(1)
    expect(filterMagpieAccountsForAgent(accounts, 'antigravity')[0]?.agent).toBe('agy-acp')

    const groups = groupMagpieAccountsByAgent(accounts, ['antigravity', 'codex'])
    expect(groups.map((g) => g.agent)).toEqual(['claude', 'devin'])
    expect(groups[1]?.activeAccount.user).toBe('devin2@example.com · Team B')
    expect(groups[1]?.accounts).toHaveLength(2)
    expect(formatMagpieAgentDisplayName('mistral-vibe')).toBe('Mistral Vibe')
    expect(formatMagpieAgentDisplayName('custom-tool')).toBe('Custom Tool')
    expect(getMagpieWindowUsedPercent(groups[1]!.activeAccount.windows[0]!)).toBe(30)
  })
})
