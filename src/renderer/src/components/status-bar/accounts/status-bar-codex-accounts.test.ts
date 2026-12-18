import { describe, expect, it } from 'vitest'
import type {
  CodexManagedAccountSummary,
  CodexRateLimitAccountsState
} from '../../../../../shared/agent-accounts/managed-account-types'
import {
  buildCodexStatusSwitchGroups,
  normalizeCodexStatusRuntimeTarget
} from './status-bar-codex-accounts'
import type { StatusSwitchGroupOptions } from './status-bar-runtime-targets'

const HOST = { runtime: 'host', wslDistro: null } as const

function account(
  id: string,
  email: string,
  extra: Partial<CodexManagedAccountSummary> = {}
): CodexManagedAccountSummary {
  return {
    id,
    email,
    managedHomeRuntime: 'host',
    wslDistro: null,
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1,
    ...extra
  }
}

function wslState(): CodexRateLimitAccountsState {
  return {
    accounts: [
      account('ubuntu', 'ubuntu@example.com', {
        managedHomeRuntime: 'wsl',
        wslDistro: 'Ubuntu'
      })
    ],
    activeAccountId: null,
    activeAccountIdsByRuntime: { host: null, wsl: { Ubuntu: 'ubuntu' } }
  }
}

describe('Codex status switcher WSL targets', () => {
  it('keeps an unresolved WSL default lane visible but read-only', () => {
    const state: CodexRateLimitAccountsState = {
      accounts: [
        account('ubuntu', 'ubuntu@example.com', {
          managedHomeRuntime: 'wsl',
          wslDistro: 'Ubuntu'
        }),
        account('debian', 'debian@example.com', {
          managedHomeRuntime: 'wsl',
          wslDistro: 'Debian'
        }),
        account('legacy', 'legacy@example.com', {
          managedHomeRuntime: 'wsl',
          wslDistro: null
        })
      ],
      activeAccountId: null,
      activeAccountIdsByRuntime: {
        host: null,
        wsl: { Ubuntu: 'ubuntu', Debian: 'debian' }
      }
    }
    expect(normalizeCodexStatusRuntimeTarget(state, { runtime: 'wsl', wslDistro: '  ' })).toEqual({
      runtime: 'wsl',
      wslDistro: null
    })
    const groups = buildCodexStatusSwitchGroups(state, { runtime: 'wsl', wslDistro: null })
    const defaultGroup = groups.find((group) => group.key === 'wsl:__default__')

    expect(defaultGroup).toMatchObject({
      readOnly: true,
      runtimeTarget: { runtime: 'wsl', wslDistro: null }
    })
    expect(defaultGroup?.targets.map((target) => target.id)).toEqual([null, 'legacy'])
    expect(defaultGroup?.targets.every((target) => target.disabled)).toBe(true)
    expect(groups.find((group) => group.key === 'wsl:ubuntu')).toMatchObject({ readOnly: false })
  })

  it('resolves a single concrete WSL distro instead of emitting a default lane', () => {
    const state = wslState()
    const target = { runtime: 'wsl' as const, wslDistro: '  ' }

    expect(normalizeCodexStatusRuntimeTarget(state, target)).toEqual({
      runtime: 'wsl',
      wslDistro: 'Ubuntu'
    })
    const groups = buildCodexStatusSwitchGroups(state, target)
    expect(groups.some((group) => group.key === 'wsl:__default__')).toBe(false)
    expect(groups.find((group) => group.key === 'wsl:ubuntu')).toMatchObject({
      readOnly: false,
      runtimeTarget: { runtime: 'wsl', wslDistro: 'Ubuntu' }
    })
  })

  it.each([
    ['remote unreachable', { remoteUnreachable: true }],
    [
      'capabilities loading',
      { wslCapabilities: { wslAvailable: true, wslDistros: ['Ubuntu'], isLoading: true } }
    ],
    [
      'distro vanished',
      { wslCapabilities: { wslAvailable: true, wslDistros: ['Debian'], isLoading: false } }
    ],
    [
      'WSL unavailable',
      { wslCapabilities: { wslAvailable: false, wslDistros: [], isLoading: false } }
    ],
    ['capabilities unavailable', { wslCapabilities: null }]
  ] satisfies [string, StatusSwitchGroupOptions][])(
    'keeps an existing WSL lane read-only when %s',
    (_reason, options) => {
      const group = buildCodexStatusSwitchGroups(
        wslState(),
        { runtime: 'wsl', wslDistro: 'Ubuntu' },
        options
      ).find((candidate) => candidate.key === 'wsl:ubuntu')

      expect(group).toMatchObject({ readOnly: true })
      expect(group?.targets.map((target) => target.id)).toEqual([null, 'ubuntu'])
      expect(group?.targets.every((target) => target.disabled)).toBe(true)
    }
  )

  it('keeps a concrete WSL lane writable when capabilities confirm the distro', () => {
    const group = buildCodexStatusSwitchGroups(
      wslState(),
      { runtime: 'wsl', wslDistro: 'Ubuntu' },
      {
        wslCapabilities: {
          wslAvailable: true,
          wslDistros: ['ubuntu'],
          isLoading: false
        }
      }
    ).find((candidate) => candidate.key === 'wsl:ubuntu')

    expect(group).toMatchObject({ readOnly: false })
    expect(group?.targets.every((target) => !target.disabled)).toBe(true)
  })

  it('keeps an ambiguous lane distinct from System default', () => {
    const state: CodexRateLimitAccountsState = {
      accounts: [],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: { Ubuntu: 'a', ubuntu: 'b' } }
    }
    const group = buildCodexStatusSwitchGroups(state, {
      runtime: 'wsl',
      wslDistro: 'uBuNtU'
    }).find((candidate) => candidate.key === 'wsl:ubuntu')

    expect(group?.targets.find((target) => target.id === null)?.active).toBe(false)
  })

  it('disables the host lane while the owning host is unreachable', () => {
    const hostGroup = buildCodexStatusSwitchGroups(wslState(), HOST, {
      remoteUnreachable: true
    })[0]

    expect(hostGroup).toMatchObject({ readOnly: true })
    expect(hostGroup.targets.every((target) => target.disabled)).toBe(true)
  })
})
