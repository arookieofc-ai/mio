import { describe, expect, it } from 'vitest'
import type { Translate } from '../i18n/mobile-i18n'
import { AccountsSnapshotSchema, type AccountsSnapshot } from './accounts-snapshot'
import {
  managedAccountRuntime,
  resolveProviderAccountSwitchRequest,
  wslRuntimeLabel
} from './provider-account-selection'

const hostTarget = { runtime: 'host' as const, wslDistro: null }
const ubuntuTarget = { runtime: 'wsl' as const, wslDistro: 'Ubuntu' }

function snapshot(options: {
  claudeTarget?: { runtime: 'host' | 'wsl'; wslDistro: string | null }
  codexTarget?: { runtime: 'host' | 'wsl'; wslDistro: string | null }
  selections?: boolean
  conflict?: boolean
}): AccountsSnapshot {
  const claudeTarget = options.claudeTarget ?? hostTarget
  const codexTarget = options.codexTarget ?? hostTarget
  const selections = options.selections !== false
  return AccountsSnapshotSchema.parse({
    claude: {
      accounts: [
        {
          id: 'claude-host',
          email: 'claude-host@example.com'
        },
        {
          id: 'claude-wsl',
          email: 'claude-wsl@example.com',
          managedAuthRuntime: 'wsl',
          wslDistro: 'Ubuntu'
        }
      ],
      activeAccountId: null,
      ...(selections
        ? {
            activeAccountIdsByRuntime: {
              host: 'claude-host',
              wsl: options.conflict
                ? { Ubuntu: 'claude-host', uBuNtU: 'claude-wsl' }
                : { Ubuntu: 'claude-wsl' }
            }
          }
        : {})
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
      activeAccountId: null,
      ...(selections
        ? {
            activeAccountIdsByRuntime: {
              host: 'codex-host',
              wsl: options.conflict
                ? { Ubuntu: 'codex-host', uBuNtU: 'codex-wsl' }
                : { Ubuntu: 'codex-wsl' }
            }
          }
        : {})
    },
    rateLimits: {
      claude: null,
      codex: null,
      claudeTarget,
      codexTarget,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: []
    }
  })
}

describe('resolveProviderAccountSwitchRequest', () => {
  it('clears the host System default with the plain RPC', () => {
    const state = snapshot({
      selections: true,
      claudeTarget: hostTarget,
      codexTarget: hostTarget
    })
    state.codex.activeAccountIdsByRuntime = { host: null, wsl: { Ubuntu: 'codex-wsl' } }
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'codex',
        accountId: null,
        live: true
      })
    ).toEqual({ method: 'accounts.selectCodex', params: { accountId: null } })
  })

  it('keeps the WSL System default on the targeted RPC for both providers', () => {
    const state = snapshot({
      claudeTarget: ubuntuTarget,
      codexTarget: ubuntuTarget
    })
    state.claude.activeAccountIdsByRuntime = { host: 'claude-host', wsl: { Ubuntu: null } }
    state.codex.activeAccountIdsByRuntime = { host: 'codex-host', wsl: { Ubuntu: null } }
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'claude',
        accountId: null,
        live: true
      })
    ).toEqual({
      method: 'accounts.selectClaudeForTarget',
      params: { accountId: null, target: ubuntuTarget }
    })
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'codex',
        accountId: null,
        live: true
      })
    ).toEqual({
      method: 'accounts.selectCodexForTarget',
      params: { accountId: null, target: ubuntuTarget }
    })
  })

  it('selects concrete accounts by id across runtimes and distros', () => {
    const state = snapshot({ codexTarget: ubuntuTarget })
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'codex',
        accountId: 'codex-wsl',
        live: true
      })
    ).toEqual({ method: 'accounts.selectCodex', params: { accountId: 'codex-wsl' } })
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'codex',
        accountId: 'codex-api',
        live: true
      })
    ).toEqual({ method: 'accounts.selectCodex', params: { accountId: 'codex-api' } })
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'codex',
        accountId: 'codex-host',
        live: true
      })
    ).toEqual({ method: 'accounts.selectCodex', params: { accountId: 'codex-host' } })
  })

  it('treats missing WSL runtime selection and alias conflicts as unresolved', () => {
    const legacyWsl = snapshot({ codexTarget: ubuntuTarget, selections: false })
    for (const accountId of [null, 'codex-wsl', 'codex-host']) {
      expect(
        resolveProviderAccountSwitchRequest({
          snapshot: legacyWsl,
          provider: 'codex',
          accountId,
          live: true
        })
      ).toBeNull()
    }

    const conflict = snapshot({
      codexTarget: { runtime: 'wsl', wslDistro: 'UBUNTU' },
      conflict: true
    })
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: conflict,
        provider: 'codex',
        accountId: 'codex-wsl',
        live: true
      })
    ).toBeNull()
  })

  it('never sends a write against a cached offline snapshot', () => {
    const state = snapshot({})
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'claude',
        accountId: 'claude-host',
        live: false
      })
    ).toBeNull()
    expect(
      resolveProviderAccountSwitchRequest({
        snapshot: state,
        provider: 'codex',
        accountId: null,
        live: false
      })
    ).toBeNull()
  })
})

describe('managedAccountRuntime', () => {
  it('reads Claude auth runtime and Codex home runtime independently', () => {
    expect(
      managedAccountRuntime('claude', { managedAuthRuntime: 'wsl', wslDistro: 'Ubuntu' })
    ).toEqual({ runtime: 'wsl', wslDistro: 'Ubuntu' })
    expect(
      managedAccountRuntime('codex', { managedHomeRuntime: 'wsl', wslDistro: 'Ubuntu' })
    ).toEqual({ runtime: 'wsl', wslDistro: 'Ubuntu' })
    expect(
      managedAccountRuntime('claude', { managedHomeRuntime: 'wsl', wslDistro: 'Ubuntu' })
    ).toEqual({ runtime: 'host', wslDistro: null })
    expect(
      managedAccountRuntime('codex', { managedAuthRuntime: 'wsl', wslDistro: 'Ubuntu' })
    ).toEqual({ runtime: 'host', wslDistro: null })
  })
})

describe('wslRuntimeLabel', () => {
  it('uses localized copy for named and unnamed WSL targets', () => {
    const t: Translate = (key, _fallback, options) =>
      options ? `${key}:${String(options.distro)}` : key
    expect(wslRuntimeLabel(t, 'Ubuntu')).toBe('worktree.desktopWslHostNotice.distroHost:Ubuntu')
    expect(wslRuntimeLabel(t, null)).toBe('session.sheets.shellWsl')
  })
})
