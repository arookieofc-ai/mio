import { getManagedAccountInlineLabel } from '../../../../../shared/agent-accounts/managed-account-display-names'
import { toClaudeManagedAccountSummary } from '../../../../../shared/agent-accounts/claude/claude-managed-account-summary'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  accountDistroKey as claudeAccountDistroKey,
  resolveAccountRuntimeSelection
} from '../../../../../shared/agent-accounts/runtime-selection'
import { claudeAccountIdentityKey } from '../../../../../shared/claude-account-identity'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import { translate } from '@/i18n/i18n'
import {
  getCodexStatusRuntimeKey,
  getCodexStatusRuntimeLabel,
  getSingleConcreteWslDistro,
  isStatusSwitchTargetWritable,
  resolveStatusWslDistroName,
  type ClaudeStatusSwitchGroup,
  type CodexStatusRuntimeTarget,
  type StatusSwitchGroupOptions
} from './status-bar-runtime-targets'

type ClaudeStatusAccount = ClaudeRateLimitAccountsState['accounts'][number]

export { getCodexStatusRuntimeKey as getClaudeStatusRuntimeKey }

function accountIdentities(accounts: ClaudeStatusAccount[], activeId: string | null | undefined) {
  const identities = new Map<
    string,
    {
      selected?: ClaudeStatusAccount
      representative: ClaudeStatusAccount
      usable?: ClaudeStatusAccount
    }
  >()
  const prefer = (left: ClaudeStatusAccount, right: ClaudeStatusAccount) =>
    Number(!!left.runsOnSystemDefault) - Number(!!right.runsOnSystemDefault) ||
    right.updatedAt - left.updatedAt ||
    left.id.localeCompare(right.id)
  for (const account of accounts) {
    const key = claudeAccountIdentityKey(account) ?? `record:${account.id}`
    const current = identities.get(key) ?? { representative: account }
    if (account.id === activeId) {
      current.selected = account
    }
    if (
      (account.apiAccount || !account.needsSignIn) &&
      (!current.usable || prefer(account, current.usable) < 0)
    ) {
      current.usable = account
    }
    if (prefer(account, current.representative) < 0) {
      current.representative = account
    }
    identities.set(key, current)
  }
  return [...identities.values()]
}

function getSingleConcreteClaudeWslDistro(state: ClaudeRateLimitAccountsState): string | null {
  return getSingleConcreteWslDistro([
    ...Object.entries(state.activeAccountIdsByRuntime?.wsl ?? {}).flatMap(([key, accountId]) =>
      accountId ? [key] : []
    ),
    ...state.accounts
      .filter((account) => account.managedAuthRuntime === 'wsl')
      .map((account) => account.wslDistro)
  ])
}

export function normalizeClaudeStatusRuntimeTarget(
  state: ClaudeRateLimitAccountsState,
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
  const concreteDistro = getSingleConcreteClaudeWslDistro(state)
  if (concreteDistro) {
    return { runtime: 'wsl', wslDistro: concreteDistro }
  }
  return target.wslDistro === null ? target : { runtime: 'wsl', wslDistro: null }
}

export function getClaudeStatusActiveId(
  state: ClaudeRateLimitAccountsState,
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

function getClaudeStatusAccountsForTarget(
  state: ClaudeRateLimitAccountsState,
  target: CodexStatusRuntimeTarget
): ClaudeStatusAccount[] {
  if (target.runtime === 'host') {
    return state.accounts.filter((account) => account.managedAuthRuntime !== 'wsl')
  }
  return state.accounts.filter(
    (account) =>
      account.managedAuthRuntime === 'wsl' &&
      claudeAccountDistroKey(account.wslDistro) === claudeAccountDistroKey(target.wslDistro)
  )
}

export function buildClaudeStatusSwitchGroups(
  state: ClaudeRateLimitAccountsState,
  currentTarget: CodexStatusRuntimeTarget,
  options: StatusSwitchGroupOptions = {}
): ClaudeStatusSwitchGroup[] {
  const groups: ClaudeStatusSwitchGroup[] = []
  const normalizedCurrentTarget = normalizeClaudeStatusRuntimeTarget(state, currentTarget)
  const makeGroup = (target: CodexStatusRuntimeTarget): ClaudeStatusSwitchGroup => {
    const activeId = getClaudeStatusActiveId(state, target)
    const accountsForTarget = getClaudeStatusAccountsForTarget(state, target)
    const identities = accountIdentities(accountsForTarget, activeId)
    const readOnly = !isStatusSwitchTargetWritable(target, options)
    return {
      key: getCodexStatusRuntimeKey(target),
      label: getCodexStatusRuntimeLabel(target, options.hostLabel),
      runtimeTarget: target,
      readOnly,
      targets: [
        {
          id: null,
          label: translate('auto.components.status.bar.StatusBar.c676918adc', 'System default'),
          active: activeId === null,
          runtimeTarget: target,
          ...(readOnly ? { disabled: true } : {})
        },
        ...identities.map(({ selected, representative, usable }) => {
          const account = selected ?? usable ?? representative
          const signedOut = !account.apiAccount && !!account.needsSignIn
          const organization =
            account.organizationName?.trim() ||
            (account.organizationUuid?.trim()
              ? translate('accounts.claude.organizationSuffix', 'Organization ···{{suffix}}', {
                  suffix: account.organizationUuid.trim().slice(-4)
                })
              : translate('accounts.claude.personalOrganization', 'Personal'))
          return {
            id: account.id,
            apiAccount: account.apiAccount,
            usageAccountId: usable?.id ?? account.id,
            usableAccountId: usable?.id ?? null,
            label: getManagedAccountInlineLabel(account),
            active: selected !== undefined,
            runtimeTarget: target,
            detail: [
              signedOut
                ? translate('auto.components.status.bar.StatusBar.signedOutAccounts', 'Signed out')
                : null,
              account.apiAccount
                ? translate('accounts.apiProvider.badge', 'API account')
                : organization,
              target.runtime === 'wsl' ? getCodexStatusRuntimeLabel(target) : null
            ]
              .filter(Boolean)
              .join(' · '),
            ...(readOnly
              ? { disabled: true }
              : signedOut
                ? {
                    disabled: true,
                    needsSignIn: true,
                    hint: translate(
                      'accounts.claude.signInRequired',
                      'Sign in again to use this account'
                    )
                  }
                : {})
          }
        })
      ]
    }
  }

  groups.push(makeGroup({ runtime: 'host', wslDistro: null }))

  const wslKeys = new Set<string>(
    Object.keys(state.activeAccountIdsByRuntime?.wsl ?? {}).map(claudeAccountDistroKey)
  )
  if (normalizedCurrentTarget.runtime === 'wsl') {
    wslKeys.add(claudeAccountDistroKey(normalizedCurrentTarget.wslDistro))
  }
  for (const account of state.accounts) {
    if (account.managedAuthRuntime === 'wsl') {
      wslKeys.add(claudeAccountDistroKey(account.wslDistro))
    }
  }
  if (options.includeFallbackWsl) {
    wslKeys.add(claudeAccountDistroKey(options.fallbackWslDistro))
  }
  if (currentTarget.runtime === 'wsl' && !currentTarget.wslDistro?.trim()) {
    const concreteDistro = getSingleConcreteClaudeWslDistro(state)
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

export type ClaudeAccountSettings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountIdsByRuntime'
  | 'activeClaudeManagedAccountId'
  | 'managedAccountDisplayNames'
>

function getClaudeStatusAccountsFromSettings(
  settings: ClaudeAccountSettings | null | undefined,
  runtimeState: ClaudeRateLimitAccountsState
): ClaudeRateLimitAccountsState | null {
  if (!settings) {
    return null
  }
  // Why: settings carry the fresh selection; host rows own what only the host reads (login, cover).
  const hostRows = new Map(runtimeState.accounts.map((account) => [account.id, account]))
  return {
    ...runtimeState,
    accounts: settings.claudeManagedAccounts
      .map((account): ClaudeStatusAccount => {
        // Settings carry the fresh name too; a retained host row may predate a rename.
        const summary = toClaudeManagedAccountSummary(account, settings.managedAccountDisplayNames)
        const hostRow = hostRows.get(account.id)
        if (hostRow && !account.apiAccount) {
          const { displayName: _hostName, ...rest } = hostRow
          return summary.displayName ? { ...rest, displayName: summary.displayName } : rest
        }
        return summary
      })
      .sort((a, b) => b.updatedAt - a.updatedAt),
    activeAccountId:
      settings.activeClaudeManagedAccountIdsByRuntime?.host ??
      settings.activeClaudeManagedAccountId ??
      null,
    activeAccountIdsByRuntime: {
      host:
        settings.activeClaudeManagedAccountIdsByRuntime?.host ??
        settings.activeClaudeManagedAccountId ??
        null,
      wsl: { ...settings.activeClaudeManagedAccountIdsByRuntime?.wsl }
    }
  }
}

// For remote ownership, desktop settings cannot override the owner’s account snapshot.

/** `ownerEnvironmentId` is the server owning the shown accounts; `null` is this desktop. */
export function resolveClaudeStatusAccountState(
  settings: ClaudeAccountSettings | null | undefined,
  runtimeState: ClaudeRateLimitAccountsState,
  ownerEnvironmentId: string | null
): ClaudeRateLimitAccountsState {
  if (ownerEnvironmentId) {
    return runtimeState
  }
  return getClaudeStatusAccountsFromSettings(settings, runtimeState) ?? runtimeState
}

export function signedInClaudeAccountCount(state: ClaudeRateLimitAccountsState): number {
  const identities = new Set(
    state.accounts
      .filter(
        (account) =>
          account.managedAuthRuntime !== 'wsl' &&
          !account.needsSignIn &&
          !account.runsOnSystemDefault
      )
      .map((account) => claudeAccountIdentityKey(account) ?? `record:${account.id}`)
  )
  const systemDefault = claudeAccountIdentityKey({
    email: state.systemDefaultEmail,
    organizationUuid: state.systemDefaultOrganizationUuid
  })
  if (systemDefault) {
    identities.add(systemDefault)
  }
  return identities.size
}
