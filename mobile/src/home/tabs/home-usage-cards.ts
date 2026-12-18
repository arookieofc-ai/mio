import {
  getActiveProviderRateLimits,
  getAntigravityUsage,
  getInactiveProviderUsage,
  getSystemDefaultProviderUsage,
  hasActiveProviderUsage,
  hasRenderableUsage,
  resolveUsageAccountSelection,
  type ProviderKey
} from '../../accounts/usage/usage-selectors'
import type { AccountsSnapshot, ProviderRateLimits } from '../../accounts/accounts-snapshot'
import { getCodexAccountDisplayDetail } from '../../../../src/shared/agent-accounts/codex-account-display-label'

export type HomeUsageCard = {
  /** The managed account's id, or null for the agent's own login (System default). */
  accountId: string | null
  email: string | null
  displayName?: string
  /** Claude's organization, or Codex's workspace plus an id prefix when accounts share an email. */
  subtitle: string | null
  active: boolean
  limits: ProviderRateLimits | null
  fetching: boolean
  /** System default shows meters only once its login has reported quota. */
  metered: boolean
}

export type HomeUsageSection = {
  provider: ProviderKey | 'antigravity'
  /** When the active login's usage was last fetched; null before the first fetch. */
  updatedAt: number | null
  cards: HomeUsageCard[]
}

const PROVIDERS: readonly ProviderKey[] = ['claude', 'codex']

function managedAccounts(snapshot: AccountsSnapshot, provider: ProviderKey) {
  return provider === 'claude'
    ? snapshot.claude.accounts.map((account) => ({
        id: account.id,
        apiAccount: account.apiAccount,
        email: account.email,
        displayName: account.displayName,
        subtitle: account.organizationName ?? null
      }))
    : snapshot.codex.accounts.map((account) => ({
        id: account.id,
        apiAccount: account.apiAccount,
        email: account.email,
        displayName: account.displayName,
        subtitle: getCodexAccountDisplayDetail(account, snapshot.codex.accounts)
      }))
}

function activeAccountIsApi(
  snapshot: AccountsSnapshot,
  provider: ProviderKey,
  activeAccountId: string | null
): boolean {
  if (activeAccountId === null) {
    return false
  }
  const accounts = provider === 'claude' ? snapshot.claude.accounts : snapshot.codex.accounts
  return accounts.find((account) => account.id === activeAccountId)?.apiAccount === true
}

/** One card per login on the provider, active first; an unselected System default shows once the host has its reading. */
export function selectHomeUsageCards(
  snapshot: AccountsSnapshot,
  provider: ProviderKey
): HomeUsageCard[] {
  const selection = resolveUsageAccountSelection(snapshot, provider)
  const activeId = selection.kind === 'selected' ? selection.accountId : null
  const activeLimits = getActiveProviderRateLimits(snapshot, provider)
  const cards: HomeUsageCard[] = []
  const systemDefault = getSystemDefaultProviderUsage(snapshot, provider, selection)
  const systemDefaultActive = selection.kind === 'selected' && activeId === null
  if (systemDefaultActive || hasActiveProviderUsage(systemDefault.limits)) {
    cards.push({
      accountId: null,
      email: null,
      subtitle: null,
      active: systemDefaultActive,
      limits: systemDefault.limits,
      fetching: systemDefault.isFetching,
      metered: hasActiveProviderUsage(systemDefault.limits)
    })
  }
  for (const account of managedAccounts(snapshot, provider)) {
    const active = selection.kind === 'selected' && account.id === activeId
    const inactive = active ? null : getInactiveProviderUsage(snapshot, provider, account.id)
    const limits = active ? activeLimits : (inactive?.rateLimits ?? null)
    const metered = !account.apiAccount
    const fetching =
      metered && (active ? limits?.status === 'fetching' : inactive?.isFetching === true)
    cards.push({
      accountId: account.id,
      email: account.email,
      displayName: account.displayName,
      subtitle: account.subtitle,
      active,
      limits: metered ? limits : null,
      fetching,
      metered
    })
  }
  return cards.sort((left, right) => Number(right.active) - Number(left.active))
}

/** The providers with usage to show on one desktop. */
export function selectHomeUsageSections(snapshot: AccountsSnapshot): HomeUsageSection[] {
  const sections: HomeUsageSection[] = PROVIDERS.filter((provider) =>
    hasRenderableUsage(snapshot, provider)
  )
    .map((provider) => {
      const selection = resolveUsageAccountSelection(snapshot, provider)
      const activeId = selection.kind === 'selected' ? selection.accountId : null
      const updatedAt =
        selection.kind === 'selected' && !activeAccountIsApi(snapshot, provider, activeId)
          ? (getActiveProviderRateLimits(snapshot, provider)?.updatedAt ?? 0)
          : 0
      return {
        provider,
        updatedAt: updatedAt > 0 ? updatedAt : null,
        cards: selectHomeUsageCards(snapshot, provider)
      }
    })
    .filter((section) => section.cards.length > 0)
  const antigravity = getAntigravityUsage(snapshot)
  if (antigravity) {
    sections.push({
      provider: 'antigravity',
      updatedAt: antigravity.updatedAt || null,
      cards: [
        {
          accountId: null,
          email: null,
          subtitle: null,
          active: false,
          limits: antigravity,
          fetching: antigravity.status === 'fetching',
          metered: true
        }
      ]
    })
  }
  return sections
}
