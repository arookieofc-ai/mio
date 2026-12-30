import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  getProviderDisplayName,
  hasUsageData
} from '../../../../shared/agent-usage/display/usage-provider-windows'
import { hostSystemDefaultUsageId } from '../../../../shared/agent-accounts/host-system-default-usage'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { Translate } from '@/i18n/use-translate'
import {
  getAccountReading,
  indexObservedAccountPlans
} from '@/lib/provider-accounts/observed-account-plans'
import {
  emptyClaudeAccountsState,
  emptyCodexAccountsState,
  type ProviderAccountsSnapshot
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  buildClaudeStatusSwitchGroups,
  resolveClaudeStatusAccountState
} from '../status-bar/accounts/status-bar-claude-accounts'
import {
  buildCodexStatusSwitchGroups,
  resolveCodexStatusAccountState
} from '../status-bar/accounts/status-bar-codex-accounts'
import {
  getCodexStatusRuntimeKey,
  type ClaudeStatusSwitchGroup,
  type CodexStatusSwitchGroup
} from '../status-bar/accounts/status-bar-runtime-targets'
import {
  getVisibleUsageProvider,
  hasUsageProviderSettingsForProvider
} from '../status-bar/composition/status-bar-provider-visibility'
import { USAGE_PROVIDER_KEYS } from '../status-bar/usage/owner-usage-rate-limits'

export type AccountUsageRow = {
  id: string
  label: string
  active?: boolean
  fetching?: boolean
  needsSignIn?: boolean
  limits: ProviderRateLimits | null
}

export type AccountUsageGroup = {
  key: string
  provider: ProviderRateLimits['provider']
  providerOnly?: boolean
  runtimeLabel?: string
  rows: AccountUsageRow[]
}

function visibleReading(
  limits: ProviderRateLimits | null | undefined
): limits is ProviderRateLimits {
  return (
    !!limits && !limits.usageMetadata?.ownerNotSetUp && !limits.usageMetadata?.unverifiableOwner
  )
}

export function hasAccountBalance(limits: ProviderRateLimits): boolean {
  const extra = limits.extraUsage
  if (!extra) {
    return false
  }
  return extra.unit === 'credits'
    ? extra.enabled || extra.unlimited || extra.balance > 0
    : extra.balance !== null || extra.spendLimit !== null || limits.provider === 'opencode-go'
}

function hasQuota(limits: ProviderRateLimits): boolean {
  return (
    hasUsageData(limits) ||
    hasAccountBalance(limits) ||
    !!limits.rateLimitResetCredits?.availableCount
  )
}

function managedUsageGroups(
  provider: 'codex' | 'claude',
  groups: (ClaudeStatusSwitchGroup | CodexStatusSwitchGroup)[],
  usage: RateLimitState,
  t: Translate,
  onlyRuntime: string | null
): AccountUsageGroup[] {
  const selected = usage[provider]
  const active = visibleReading(selected) && selected.provider === provider ? selected : null
  const target = provider === 'codex' ? usage.codexTarget : usage.claudeTarget
  const inactive = (
    provider === 'codex' ? usage.inactiveCodexAccounts : usage.inactiveClaudeAccounts
  ).filter(
    ({ rateLimits }) =>
      !rateLimits || (visibleReading(rateLimits) && rateLimits.provider === provider)
  )
  const plans = indexObservedAccountPlans(active, inactive)
  const cache = new Map(inactive.map((entry) => [entry.accountId, entry]))
  const result: AccountUsageGroup[] = []
  for (const group of groups) {
    if (onlyRuntime && group.key !== onlyRuntime) {
      continue
    }
    const rows: AccountUsageRow[] = []
    const current = group.key === getCodexStatusRuntimeKey(target) ? active : null
    for (const account of group.targets) {
      if (account.apiAccount) {
        continue
      }
      const savedId = ('usageAccountId' in account && account.usageAccountId) || account.id
      const id = savedId ?? hostSystemDefaultUsageId(provider, group.runtimeTarget)
      const cached = id && !account.active ? cache.get(id) : null
      const observed = savedId ? getAccountReading(plans, savedId, group.runtimeTarget) : null
      let limits = observed?.limits ?? null
      if (!savedId) {
        // A system login has no saved id. Do not relabel an outgoing account's reading on a switch.
        const system = account.active ? current : cached?.rateLimits
        if (
          (account.active && group.targets.some(({ id }) => id !== null)) ||
          !visibleReading(system) ||
          system.usageMetadata?.readingAccount ||
          system.usageMetadata?.authFailureAccount ||
          !hasQuota(system)
        ) {
          continue
        }
        limits = system
      } else if (!limits) {
        const failure = current?.usageMetadata?.authFailureAccount
        if (
          failure?.accountId === savedId &&
          getCodexStatusRuntimeKey(failure) === group.key &&
          !current?.usageMetadata?.readingAccount
        ) {
          limits = current
        } else if (
          cached?.rateLimits?.status === 'error' &&
          !hasQuota(cached.rateLimits) &&
          !cached.rateLimits.usageMetadata?.readingAccount &&
          (!cached.rateLimits.usageMetadata?.authFailureAccount ||
            cached.rateLimits.usageMetadata.authFailureAccount.accountId === savedId)
        ) {
          limits = cached.rateLimits
        }
      }
      rows.push({
        id: id ?? 'default',
        label: account.label,
        active: account.active,
        needsSignIn: 'needsSignIn' in account && account.needsSignIn,
        fetching:
          observed?.fetching ??
          (account.active ? current?.status === 'fetching' : cached?.isFetching),
        limits
      })
    }
    // Older hosts can publish a provider reading without identifying the selected login.
    if (
      current &&
      !current.usageMetadata?.readingAccount &&
      !current.usageMetadata?.authFailureAccount &&
      !rows.some((row) => row.limits === current) &&
      (hasQuota(current) || current.status === 'error')
    ) {
      rows.push({
        id: 'provider',
        label: t('stats.quota.unattributed', 'Account not identified'),
        limits: current
      })
    }
    if (rows.length > 0) {
      result.push({
        key: `${provider}:${group.key}`,
        provider,
        runtimeLabel: group.runtimeTarget.runtime === 'wsl' ? group.label : undefined,
        rows: rows.sort((a, b) => Number(!!b.active) - Number(!!a.active))
      })
    }
  }
  return result
}

export function buildAccountUsageGroups(
  usage: RateLimitState,
  settings: GlobalSettings | null,
  remote: ProviderAccountsSnapshot | null,
  t: Translate,
  wslHostDistro: string | null = null
): AccountUsageGroup[] {
  const codex =
    remote?.codex ?? resolveCodexStatusAccountState(settings, emptyCodexAccountsState(), null)
  const claude =
    remote?.claude ?? resolveClaudeStatusAccountState(settings, emptyClaudeAccountsState(), null)
  const onlyRuntime = wslHostDistro
    ? getCodexStatusRuntimeKey({ runtime: 'wsl', wslDistro: wslHostDistro })
    : null
  const groups = [
    ...managedUsageGroups(
      'codex',
      buildCodexStatusSwitchGroups(codex, usage.codexTarget),
      usage,
      t,
      onlyRuntime
    ),
    ...managedUsageGroups(
      'claude',
      buildClaudeStatusSwitchGroups(claude, usage.claudeTarget),
      usage,
      t,
      onlyRuntime
    )
  ]
  if (onlyRuntime) {
    return groups
  }
  for (const key of USAGE_PROVIDER_KEYS) {
    const limits = usage[key]
    if (
      key === 'codex' ||
      key === 'claude' ||
      !visibleReading(limits) ||
      (limits.status === 'idle' &&
        !hasQuota(limits) &&
        !hasUsageProviderSettingsForProvider(limits.provider, usage)) ||
      !getVisibleUsageProvider(limits.provider, limits, usage)
    ) {
      continue
    }
    const provider = limits.provider
    groups.push({
      key,
      provider,
      providerOnly: true,
      rows: [{ id: provider, label: getProviderDisplayName(provider), limits }]
    })
  }
  return groups
}
