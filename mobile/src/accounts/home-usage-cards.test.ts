import { describe, expect, it } from 'vitest'
import { selectHomeUsageCards, selectHomeUsageSections } from '../home/tabs/home-usage-cards'
import { AccountsSnapshotSchema, type AccountsSnapshot } from './accounts-snapshot'
import { withoutAccountUsage } from './accounts-snapshot-stream'
import { resolveProviderAccountSwitchRequest } from './provider-account-selection'
import { resolveUsageAccountSelection } from './usage/usage-selectors'

function providerUsage(provider: 'claude' | 'codex', usedPercent: number, updatedAt: number) {
  return {
    provider,
    session: {
      usedPercent,
      windowMinutes: 300,
      resetsAt: null,
      resetDescription: null
    },
    weekly: null,
    updatedAt,
    error: null,
    status: 'ok' as const
  }
}

function snapshot(): AccountsSnapshot {
  return AccountsSnapshotSchema.parse({
    claude: {
      accounts: [
        {
          id: 'claude-host',
          email: 'claude-host@example.com'
        }
      ],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: 'claude-host', wsl: {} }
    },
    codex: {
      accounts: [
        {
          id: 'codex-host',
          email: 'codex-host@example.com',
          updatedAt: 1
        },
        {
          id: 'codex-api',
          email: 'codex-api@example.com',
          updatedAt: 1,
          apiAccount: true
        },
        {
          id: 'codex-wsl',
          email: 'codex-wsl@example.com',
          updatedAt: 1,
          managedHomeRuntime: 'wsl',
          wslDistro: 'Ubuntu'
        }
      ],
      activeAccountId: 'codex-host',
      activeAccountIdsByRuntime: {
        host: 'codex-host',
        wsl: { Ubuntu: 'codex-wsl' }
      }
    },
    rateLimits: {
      claude: null,
      codex: providerUsage('codex', 35, 500),
      claudeTarget: { runtime: 'host', wslDistro: null },
      codexTarget: { runtime: 'host', wslDistro: null },
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: [
        {
          accountId: 'codex-wsl',
          rateLimits: providerUsage('codex', 12, 400),
          updatedAt: 400,
          isFetching: false
        },
        {
          accountId: 'codex-api',
          rateLimits: providerUsage('codex', 99, 400),
          updatedAt: 400,
          isFetching: true
        },
        {
          accountId: 'codex-system-default',
          rateLimits: providerUsage('codex', 20, 300),
          updatedAt: 300,
          isFetching: false
        }
      ]
    }
  })
}

describe('withoutAccountUsage', () => {
  it('keeps accounts, selection, and targets while dropping every usage number', () => {
    const live = snapshot()
    const cached = withoutAccountUsage(live)
    expect(cached).not.toBeNull()
    if (!cached) {
      return
    }
    expect(cached.claude).toEqual(live.claude)
    expect(cached.codex).toEqual(live.codex)
    expect(cached.rateLimits.claudeTarget).toEqual(live.rateLimits.claudeTarget)
    expect(cached.rateLimits.codexTarget).toEqual(live.rateLimits.codexTarget)
    expect(cached.rateLimits.claude).toBeNull()
    expect(cached.rateLimits.codex).toBeNull()
    expect(cached.rateLimits.inactiveClaudeAccounts).toEqual([])
    expect(cached.rateLimits.inactiveCodexAccounts).toEqual([])
    expect(resolveUsageAccountSelection(cached, 'codex')).toEqual(
      resolveUsageAccountSelection(live, 'codex')
    )
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: cached,
        provider: 'codex',
        accountId: 'codex-wsl',
        live: false
      })
    ).toBeNull()
    for (const section of selectHomeUsageSections(cached)) {
      if (section.provider === 'antigravity') {
        continue
      }
      expect(section.updatedAt).toBeNull()
      for (const card of section.cards) {
        expect(card.limits).toBeNull()
        expect(card.fetching).toBe(false)
      }
    }
  })
})

describe('selectHomeUsageCards', () => {
  it('marks only the target lane active and keeps inactive readings on their own accounts', () => {
    const cards = selectHomeUsageCards(snapshot(), 'codex')
    const host = cards.find((card) => card.accountId === 'codex-host')
    const wsl = cards.find((card) => card.accountId === 'codex-wsl')
    expect(host?.active).toBe(true)
    expect(host?.limits?.session?.usedPercent).toBe(35)
    expect(wsl?.active).toBe(false)
    expect(wsl?.limits?.session?.usedPercent).toBe(12)
    const codex = selectHomeUsageSections(snapshot()).find(
      (section) => section.provider === 'codex'
    )
    expect(codex?.updatedAt).toBe(500)
  })

  it('treats API accounts as unmetered even when a reading is present', () => {
    const state = snapshot()
    state.codex.activeAccountIdsByRuntime = {
      host: 'codex-api',
      wsl: { Ubuntu: 'codex-wsl' }
    }
    const cards = selectHomeUsageCards(state, 'codex')
    const activeApi = cards.find((card) => card.accountId === 'codex-api')
    expect(activeApi?.active).toBe(true)
    expect(activeApi?.metered).toBe(false)
    expect(activeApi?.limits).toBeNull()
    expect(activeApi?.fetching).toBe(false)

    state.codex.activeAccountIdsByRuntime = {
      host: 'codex-host',
      wsl: { Ubuntu: 'codex-wsl' }
    }
    const inactiveApi = selectHomeUsageCards(state, 'codex').find(
      (card) => card.accountId === 'codex-api'
    )
    expect(inactiveApi?.metered).toBe(false)
    expect(inactiveApi?.limits).toBeNull()
    expect(inactiveApi?.fetching).toBe(false)
  })

  it('does not claim an active account or System default usage when the target is unresolved', () => {
    const state = AccountsSnapshotSchema.parse({
      claude: { accounts: [], activeAccountId: null },
      codex: {
        accounts: [
          {
            id: 'codex-host',
            email: 'host@example.com',
            updatedAt: 1
          },
          {
            id: 'codex-wsl',
            email: 'wsl@example.com',
            updatedAt: 1,
            managedHomeRuntime: 'wsl',
            wslDistro: 'Ubuntu'
          }
        ],
        activeAccountId: 'codex-host'
      },
      rateLimits: {
        claude: null,
        codex: providerUsage('codex', 44, 900),
        codexTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' },
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: [
          {
            accountId: 'codex-wsl',
            rateLimits: providerUsage('codex', 12, 800),
            updatedAt: 800,
            isFetching: false
          }
        ]
      }
    })
    expect(resolveUsageAccountSelection(state, 'codex')).toEqual({ kind: 'unresolved' })
    const cards = selectHomeUsageCards(state, 'codex')
    expect(cards.some((card) => card.accountId === null)).toBe(false)
    expect(cards.every((card) => !card.active)).toBe(true)
    expect(cards.find((card) => card.accountId === 'codex-wsl')?.limits?.session?.usedPercent).toBe(
      12
    )
    const codex = selectHomeUsageSections(state).find((section) => section.provider === 'codex')
    expect(codex?.updatedAt).toBeNull()
  })

  it('drops an unresolved section with no renderable cards', () => {
    const state = AccountsSnapshotSchema.parse({
      claude: { accounts: [], activeAccountId: null },
      codex: { accounts: [], activeAccountId: 'stale-id' },
      rateLimits: {
        claude: null,
        codex: providerUsage('codex', 44, 900),
        codexTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' },
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: []
      }
    })
    expect(selectHomeUsageSections(state)).toEqual([])
  })
})
