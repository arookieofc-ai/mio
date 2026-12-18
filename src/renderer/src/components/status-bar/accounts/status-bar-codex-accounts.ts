import {
  getManagedAccountDisplayName,
  getManagedAccountPrimaryLabel
} from '../../../../../shared/agent-accounts/managed-account-display-names'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { CodexRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import { resolveAccountRuntimeSelection } from '../../../../../shared/agent-accounts/runtime-selection'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { isCodexUsageSignInRequired } from '../../../../../shared/agent-accounts/codex/codex-auth-errors'
import { translate } from '@/i18n/i18n'
import {
  getCodexAccountDisplayDetail,
  getCodexAccountDisplayLabel
} from '../../../../../shared/agent-accounts/codex-account-display-label'
import {
  getCodexStatusRuntimeKey,
  getCodexStatusRuntimeLabel,
  getCodexStatusWslKey,
  getSingleConcreteWslDistro,
  isStatusSwitchTargetWritable,
  resolveStatusWslDistroName,
  type CodexStatusRuntimeTarget,
  type CodexStatusSwitchGroup,
  type StatusSwitchGroupOptions
} from './status-bar-runtime-targets'

type CodexStatusAccount = CodexRateLimitAccountsState['accounts'][number]

function getSingleConcreteCodexWslDistro(state: CodexRateLimitAccountsState): string | null {
  return getSingleConcreteWslDistro([
    ...Object.entries(state.activeAccountIdsByRuntime?.wsl ?? {}).flatMap(([key, accountId]) =>
      accountId ? [key] : []
    ),
    ...state.accounts
      .filter((account) => account.managedHomeRuntime === 'wsl')
      .map((account) => account.wslDistro)
  ])
}

export function normalizeCodexStatusRuntimeTarget(
  state: CodexRateLimitAccountsState,
  target: CodexStatusRuntimeTarget
): CodexStatusRuntimeTarget {
  if (target.runtime !== 'wsl') {
    return target
  }
  const trimmedDistro = target.wslDistro?.trim() ?? null
  if (trimmedDistro) {
    return trimmedDistro === target.wslDistro
      ? target
      : { runtime: 'wsl', wslDistro: trimmedDistro }
  }
  const concreteDistro = getSingleConcreteCodexWslDistro(state)
  if (concreteDistro) {
    return { runtime: 'wsl', wslDistro: concreteDistro }
  }
  return target.wslDistro === null ? target : { runtime: 'wsl', wslDistro: null }
}

function resolveCodexStatusActiveId(
  state: Pick<CodexRateLimitAccountsState, 'activeAccountId' | 'activeAccountIdsByRuntime'>,
  target: CodexStatusRuntimeTarget
): string | null | undefined {
  const result = resolveAccountRuntimeSelection(
    {
      host: state.activeAccountIdsByRuntime?.host ?? state.activeAccountId ?? null,
      wsl: state.activeAccountIdsByRuntime?.wsl ?? {}
    },
    target
  )
  return result.kind === 'selected' ? result.accountId : undefined
}

export function getCodexStatusActiveId(
  state: Pick<CodexRateLimitAccountsState, 'activeAccountId' | 'activeAccountIdsByRuntime'>,
  target: CodexStatusRuntimeTarget
): string | null {
  return resolveCodexStatusActiveId(state, target) ?? null
}

export function scopeCodexAuthFailure(
  limits: ProviderRateLimits,
  activeAccountId: string | null
): ProviderRateLimits {
  const account = limits.usageMetadata?.authFailureAccount
  // Settings and usage can arrive separately during an account switch.
  if (
    account &&
    account.accountId !== activeAccountId &&
    limits.status === 'error' &&
    isCodexUsageSignInRequired(limits)
  ) {
    return {
      provider: 'codex',
      session: null,
      weekly: null,
      updatedAt: 0,
      status: 'fetching',
      error: null
    }
  }
  return limits
}

function getCodexStatusAccountsForTarget(
  state: CodexRateLimitAccountsState,
  target: CodexStatusRuntimeTarget
): CodexStatusAccount[] {
  if (target.runtime === 'host') {
    return state.accounts.filter((account) => account.managedHomeRuntime !== 'wsl')
  }
  return state.accounts.filter(
    (account) =>
      account.managedHomeRuntime === 'wsl' &&
      getCodexStatusWslKey(account.wslDistro) === getCodexStatusWslKey(target.wslDistro)
  )
}

export function buildCodexStatusSwitchGroups(
  state: CodexRateLimitAccountsState,
  currentTarget: CodexStatusRuntimeTarget,
  options: StatusSwitchGroupOptions = {}
): CodexStatusSwitchGroup[] {
  const groups: CodexStatusSwitchGroup[] = []
  const normalizedCurrentTarget = normalizeCodexStatusRuntimeTarget(state, currentTarget)
  const makeGroup = (target: CodexStatusRuntimeTarget): CodexStatusSwitchGroup => {
    const activeId = resolveCodexStatusActiveId(state, target)
    const accountsForTarget = getCodexStatusAccountsForTarget(state, target)
    const systemDefaultLabel = translate(
      'auto.components.status.bar.StatusBar.c676918adc',
      'System default'
    )
    const readOnly = !isStatusSwitchTargetWritable(target, options)
    return {
      key: getCodexStatusRuntimeKey(target),
      label: getCodexStatusRuntimeLabel(target, options.hostLabel),
      runtimeTarget: target,
      readOnly,
      targets: [
        {
          id: null,
          label: systemDefaultLabel,
          name: systemDefaultLabel,
          detail: null,
          active: activeId === null,
          runtimeTarget: target,
          ...(readOnly ? { disabled: true } : {})
        },
        ...accountsForTarget.map((account) => ({
          id: account.id,
          apiAccount: account.apiAccount,
          label: getCodexAccountDisplayLabel(account, accountsForTarget),
          name: getManagedAccountPrimaryLabel(account),
          detail:
            [
              account.apiAccount ? translate('accounts.apiProvider.badge', 'API account') : null,
              account.displayName ? account.email : null,
              getCodexAccountDisplayDetail(account, accountsForTarget)
            ]
              .filter(Boolean)
              .join(' · ') || null,
          active: account.id === activeId,
          runtimeTarget: target,
          ...(readOnly ? { disabled: true } : {})
        }))
      ]
    }
  }

  groups.push(makeGroup({ runtime: 'host', wslDistro: null }))

  const wslKeys = new Set(
    Object.keys(state.activeAccountIdsByRuntime?.wsl ?? {}).map(getCodexStatusWslKey)
  )
  if (normalizedCurrentTarget.runtime === 'wsl') {
    wslKeys.add(getCodexStatusWslKey(normalizedCurrentTarget.wslDistro))
  }
  for (const account of state.accounts) {
    if (account.managedHomeRuntime === 'wsl') {
      wslKeys.add(getCodexStatusWslKey(account.wslDistro))
    }
  }
  if (options.includeFallbackWsl) {
    wslKeys.add(getCodexStatusWslKey(options.fallbackWslDistro))
  }
  if (currentTarget.runtime === 'wsl' && !currentTarget.wslDistro?.trim()) {
    const concreteDistro = getSingleConcreteCodexWslDistro(state)
    if (concreteDistro) {
      wslKeys.delete('__default__')
    }
  }

  for (const key of Array.from(wslKeys).sort((a, b) => {
    if (a === '__default__') {
      return -1
    }
    if (b === '__default__') {
      return 1
    }
    return a.localeCompare(b)
  })) {
    const distro = resolveStatusWslDistroName(key, [
      currentTarget.wslDistro,
      ...state.accounts.map((account) => account.wslDistro),
      options.fallbackWslDistro,
      ...Object.keys(state.activeAccountIdsByRuntime?.wsl ?? {})
    ])
    groups.push(makeGroup({ runtime: 'wsl', wslDistro: distro }))
  }

  return groups
}

function withCodexDisplayName(
  settings: GlobalSettings,
  accountId: string
): { displayName?: string } {
  const displayName = getManagedAccountDisplayName(
    settings.managedAccountDisplayNames,
    'codex',
    accountId
  )
  return displayName ? { displayName } : {}
}

function getCodexStatusAccountsFromSettings(
  settings: GlobalSettings | null | undefined
): CodexRateLimitAccountsState | null {
  if (!settings) {
    return null
  }
  return {
    accounts: settings.codexManagedAccounts
      .map((account) => ({
        id: account.id,
        apiAccount: account.apiAccount,
        email: account.email,
        ...withCodexDisplayName(settings, account.id),
        managedHomeRuntime: account.managedHomeRuntime ?? 'host',
        wslDistro: account.wslDistro ?? null,
        providerAccountId: account.providerAccountId ?? null,
        workspaceLabel: account.workspaceLabel ?? null,
        workspaceAccountId: account.workspaceAccountId ?? null,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
        lastAuthenticatedAt: account.lastAuthenticatedAt
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt),
    activeAccountId:
      settings.activeCodexManagedAccountIdsByRuntime?.host ??
      settings.activeCodexManagedAccountId ??
      null,
    activeAccountIdsByRuntime: {
      host:
        settings.activeCodexManagedAccountIdsByRuntime?.host ??
        settings.activeCodexManagedAccountId ??
        null,
      wsl: { ...settings.activeCodexManagedAccountIdsByRuntime?.wsl }
    }
  }
}

/** `ownerEnvironmentId` is the server owning the shown accounts; `null` is this desktop. */
export function resolveCodexStatusAccountState(
  settings: GlobalSettings | null | undefined,
  runtimeState: CodexRateLimitAccountsState,
  ownerEnvironmentId: string | null
): CodexRateLimitAccountsState {
  if (ownerEnvironmentId) {
    return runtimeState
  }
  return getCodexStatusAccountsFromSettings(settings) ?? runtimeState
}
