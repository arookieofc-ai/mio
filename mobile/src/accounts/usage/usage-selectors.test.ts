import { describe, expect, it } from 'vitest'
import { AccountsSnapshotSchema } from '../accounts-snapshot'
import { getSystemDefaultProviderUsage, resolveUsageAccountSelection } from './usage-selectors'

function snapshot(
  codexTarget: { runtime: 'host' | 'wsl'; wslDistro: string | null },
  codexSelection?: { host: string | null; wsl: Record<string, string | null> }
) {
  return AccountsSnapshotSchema.parse({
    claude: { accounts: [], activeAccountId: null },
    codex: {
      accounts: [],
      activeAccountId: 'work',
      ...(codexSelection ? { activeAccountIdsByRuntime: codexSelection } : {})
    },
    rateLimits: {
      claude: null,
      codex: null,
      codexTarget,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: [
        {
          accountId: 'codex-system-default',
          rateLimits: {
            provider: 'codex',
            session: {
              usedPercent: 12,
              windowMinutes: 300,
              resetsAt: null,
              resetDescription: null
            },
            weekly: null,
            updatedAt: 1,
            error: null,
            status: 'ok'
          },
          updatedAt: 1,
          isFetching: false
        }
      ]
    }
  })
}

const hostTarget = { runtime: 'host' as const, wslDistro: null }
const selection = { kind: 'selected' as const, accountId: 'work' }

describe('resolveUsageAccountSelection', () => {
  it('uses activeAccountId only for a legacy host snapshot', () => {
    expect(resolveUsageAccountSelection(snapshot(hostTarget), 'codex')).toEqual(selection)
    expect(
      resolveUsageAccountSelection(snapshot({ runtime: 'wsl', wslDistro: 'Ubuntu' }), 'codex')
    ).toEqual({ kind: 'unresolved' })
  })

  it('falls back across WSL distro casing but keeps conflicting aliases unresolved', () => {
    const fallback = snapshot(
      { runtime: 'wsl', wslDistro: 'UBUNTU' },
      { host: 'host-account', wsl: { Ubuntu: 'wsl-account' } }
    )
    expect(resolveUsageAccountSelection(fallback, 'codex')).toEqual({
      kind: 'selected',
      accountId: 'wsl-account'
    })

    const conflict = snapshot(
      { runtime: 'wsl', wslDistro: 'uBuNtU' },
      { host: 'host-account', wsl: { Ubuntu: 'first', ubuntu: 'second' } }
    )
    expect(resolveUsageAccountSelection(conflict, 'codex')).toEqual({ kind: 'unresolved' })
  })

  it('reads each provider from its own runtime target', () => {
    const both = AccountsSnapshotSchema.parse({
      claude: {
        accounts: [],
        activeAccountId: null,
        activeAccountIdsByRuntime: { host: null, wsl: { Ubuntu: 'claude-wsl' } }
      },
      codex: {
        accounts: [],
        activeAccountId: 'codex-host',
        activeAccountIdsByRuntime: { host: 'codex-host', wsl: {} }
      },
      rateLimits: {
        claude: null,
        codex: null,
        claudeTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' },
        codexTarget: hostTarget,
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: []
      }
    })
    expect(resolveUsageAccountSelection(both, 'claude')).toEqual({
      kind: 'selected',
      accountId: 'claude-wsl'
    })
    expect(resolveUsageAccountSelection(both, 'codex')).toEqual({
      kind: 'selected',
      accountId: 'codex-host'
    })
  })
})

describe('getSystemDefaultProviderUsage', () => {
  it('shows the host System default reading only on a host Codex target', () => {
    const host = getSystemDefaultProviderUsage(snapshot(hostTarget), 'codex', selection)
    const wsl = getSystemDefaultProviderUsage(
      snapshot({ runtime: 'wsl', wslDistro: 'Ubuntu' }),
      'codex',
      selection
    )
    expect(host.limits?.session?.usedPercent).toBe(12)
    expect(wsl.limits).toBeNull()
  })

  it('hides System default usage when the target cannot be resolved', () => {
    const legacyWsl = snapshot({ runtime: 'wsl', wslDistro: 'Ubuntu' })
    expect(
      getSystemDefaultProviderUsage(
        legacyWsl,
        'codex',
        resolveUsageAccountSelection(legacyWsl, 'codex')
      )
    ).toEqual({ limits: null, isFetching: false })
  })
})
