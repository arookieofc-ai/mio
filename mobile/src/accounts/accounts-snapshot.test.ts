import { describe, expect, it } from 'vitest'
import { AccountsSnapshotSchema } from './accounts-snapshot'
import { resolveUsageAccountSelection } from './usage/usage-selectors'

function baseSnapshot() {
  return {
    claude: {
      accounts: [
        {
          id: 'claude-host',
          email: 'claude@example.com'
        }
      ],
      activeAccountId: 'claude-host'
    },
    codex: {
      accounts: [
        {
          id: 'codex-host',
          email: 'codex@example.com',
          updatedAt: 10
        }
      ],
      activeAccountId: 'codex-host'
    },
    rateLimits: {
      claude: null,
      codex: null,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: []
    }
  }
}

function usage(provider: 'claude' | 'codex') {
  return {
    provider,
    session: null,
    weekly: null,
    updatedAt: 10,
    error: null,
    status: 'ok' as const
  }
}

describe('AccountsSnapshotSchema', () => {
  it('defaults legacy host snapshots to host targets and keeps activeAccountId selection', () => {
    const parsed = AccountsSnapshotSchema.parse(baseSnapshot())
    expect(parsed.rateLimits.claudeTarget).toEqual({ runtime: 'host', wslDistro: null })
    expect(parsed.rateLimits.codexTarget).toEqual({ runtime: 'host', wslDistro: null })
    expect(parsed.claude.activeAccountIdsByRuntime).toBeUndefined()
    expect(resolveUsageAccountSelection(parsed, 'claude')).toEqual({
      kind: 'selected',
      accountId: 'claude-host'
    })
    expect(resolveUsageAccountSelection(parsed, 'codex')).toEqual({
      kind: 'selected',
      accountId: 'codex-host'
    })
  })

  it('keeps each WSL API selection separate from its host account', () => {
    const host = baseSnapshot()
    const target = { runtime: 'wsl', wslDistro: 'Ubuntu' }
    const parsed = AccountsSnapshotSchema.parse({
      claude: {
        ...host.claude,
        accounts: [
          ...host.claude.accounts,
          {
            id: 'claude-api',
            email: 'Claude API',
            apiAccount: true,
            managedAuthRuntime: 'wsl',
            wslDistro: 'Ubuntu'
          }
        ],
        activeAccountIdsByRuntime: { host: 'claude-host', wsl: { Ubuntu: 'claude-api' } }
      },
      codex: {
        ...host.codex,
        accounts: [
          ...host.codex.accounts,
          {
            id: 'codex-api',
            email: 'Codex API',
            updatedAt: 1,
            apiAccount: true,
            managedHomeRuntime: 'wsl',
            wslDistro: 'Ubuntu'
          }
        ],
        activeAccountIdsByRuntime: { host: 'codex-host', wsl: { Ubuntu: 'codex-api' } }
      },
      rateLimits: { ...host.rateLimits, claudeTarget: target, codexTarget: target }
    })
    expect(resolveUsageAccountSelection(parsed, 'claude')).toEqual({
      kind: 'selected',
      accountId: 'claude-api'
    })
    expect(resolveUsageAccountSelection(parsed, 'codex')).toEqual({
      kind: 'selected',
      accountId: 'codex-api'
    })
    expect(parsed.claude.accounts[1].apiAccount).toBe(true)
    expect(parsed.codex.accounts[1].apiAccount).toBe(true)
  })

  it('rejects ambiguous account locations and mismatched provider usage', () => {
    const host = baseSnapshot()
    for (const rateLimits of [
      { claudeTarget: { runtime: 'host', wslDistro: 'Ubuntu' } },
      { codexTarget: { runtime: 'wsl', wslDistro: ' Ubuntu' } },
      { claude: usage('codex') },
      { codex: usage('claude') },
      {
        inactiveClaudeAccounts: [
          { accountId: 'claude-host', rateLimits: usage('codex'), updatedAt: 10, isFetching: false }
        ]
      },
      {
        inactiveCodexAccounts: [
          { accountId: 'codex-host', rateLimits: usage('claude'), updatedAt: 10, isFetching: false }
        ]
      }
    ]) {
      expect(
        AccountsSnapshotSchema.safeParse({
          ...host,
          rateLimits: { ...host.rateLimits, ...rateLimits }
        }).success
      ).toBe(false)
    }
    for (const [provider, runtimeField] of [
      ['claude', 'managedAuthRuntime'],
      ['codex', 'managedHomeRuntime']
    ] as const) {
      for (const invalid of [
        { [runtimeField]: 'host', wslDistro: 'Ubuntu' },
        { [runtimeField]: 'wsl', wslDistro: 'Ubuntu ' },
        { [runtimeField]: 'wsl', apiAccount: true, wslDistro: null },
        { [runtimeField]: 'wsl', apiAccount: true, wslDistro: '__default__' }
      ]) {
        const result = AccountsSnapshotSchema.safeParse({
          ...host,
          [provider]: {
            ...host[provider],
            accounts: [{ ...host[provider].accounts[0], ...invalid }]
          }
        })
        expect(result.success).toBe(false)
      }
    }
  })
})
