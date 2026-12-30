import { View, ActivityIndicator } from 'react-native'
import type { AccountsSnapshot } from './accounts-snapshot'
import { ClaudeIcon, OpenAIIcon } from '../components/icons/AgentIcons'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { getProviderDisplayName } from '../../../src/shared/agent-usage/display/usage-provider-windows'
import { isProviderApiAccount } from '../../../src/shared/agent-accounts/managed-account-types'
import {
  getManagedAccountInlineLabel,
  getManagedAccountPrimaryLabel
} from '../../../src/shared/agent-accounts/managed-account-display-names'
import {
  getCodexAccountDisplayDetail,
  getCodexAccountDisplayLabel
} from '../../../src/shared/agent-accounts/codex-account-display-label'
import { ProviderUsageWindows } from './ProviderUsageWindows'
import {
  getActiveProviderRateLimits,
  getInactiveProviderUsage,
  getSystemDefaultProviderUsage,
  hasActiveProviderUsage,
  resolveUsageAccountSelection,
  type ProviderKey
} from './usage/usage-selectors'
import { getCodexResetCreditSummary } from './usage/codex-reset-credit'
import { CodexResetCreditAction } from './usage/CodexResetCreditAction'
import { UsageStatusNote } from './usage/UsageStatusNote'
import { managedAccountRuntime, wslRuntimeLabel } from './provider-account-selection'
import type { AccountsScreenSignIn } from './sign-in/use-accounts-screen-sign-in'

export function ManagedProviderAccountSection({
  provider,
  snapshot,
  now,
  live,
  busyAccountId,
  codexResetSupported,
  codexResetting,
  codexResetScopeLabel,
  codexResetReady,
  signIn,
  onSelect,
  onConfirmCodexReset
}: {
  provider: ProviderKey
  snapshot: AccountsSnapshot
  now: number
  live: boolean
  busyAccountId: string | null
  codexResetSupported: boolean
  codexResetting: boolean
  codexResetScopeLabel: string | null
  codexResetReady: boolean
  signIn: AccountsScreenSignIn
  onSelect: (provider: ProviderKey, accountId: string | null) => void
  onConfirmCodexReset: () => void
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const state = provider === 'claude' ? snapshot.claude : snapshot.codex
  const selection = resolveUsageAccountSelection(snapshot, provider)
  const selectionResolved = selection.kind === 'selected'
  const activeAccountId = selection.kind === 'selected' ? selection.accountId : null
  const systemDefaultSelected = selectionResolved && activeAccountId === null
  const target = snapshot.rateLimits[`${provider}Target`]
  const activeUsage = getActiveProviderRateLimits(snapshot, provider)
  const systemDefaultUsage = getSystemDefaultProviderUsage(snapshot, provider, selection)
  const resetCredit = provider === 'codex' ? getCodexResetCreditSummary(activeUsage, now, t) : null
  const Icon = provider === 'claude' ? ClaudeIcon : OpenAIIcon
  // Stored rows may name a selection or Codex target the desktop has since changed.
  const switchBlocked = busyAccountId !== null || codexResetting || !live
  const spinner = <ActivityIndicator size="small" color={colors.textSecondary} />
  const agent = getProviderDisplayName(provider)
  type Row = (typeof state.accounts)[number]
  const renderAccount = (account: Row) => {
    const api = isProviderApiAccount(account)
    const isActive = selection.kind === 'selected' && selection.accountId === account.id
    const inactiveEntry = !isActive
      ? getInactiveProviderUsage(snapshot, provider, account.id)
      : null
    const usage = isActive ? activeUsage : (inactiveEntry?.rateLimits ?? null)
    const isFetching =
      (isActive && usage?.status === 'fetching') ||
      (!isActive && inactiveEntry?.isFetching === true)
    const title = getManagedAccountPrimaryLabel(account)
    // Codex logins can share an email across workspaces; desktop tells them apart the same way.
    const detail =
      provider === 'codex' ? getCodexAccountDisplayDetail(account, state.accounts) : null
    const accountRuntime = managedAccountRuntime(provider, account)
    const wslLabel =
      accountRuntime.runtime === 'wsl' ? wslRuntimeLabel(t, accountRuntime.wslDistro) : null
    const apiLabel = api
      ? t(
          'auto.lib.rateLimits.errors.noSubscriptionApiKeyBilling',
          'No subscription plan — API key billing'
        )
      : null
    const signedOutRow = signIn.rowFor(provider, account, activeAccountId, snapshot)
    const { signedOut, offerSignIn } = signedOutRow
    return (
      <ListRow
        key={account.id}
        title={title}
        subtitle={
          [
            title === account.email ? null : account.email,
            wslLabel,
            apiLabel,
            detail,
            signedOutRow.note
          ]
            .filter(Boolean)
            .join(' · ') || undefined
        }
        {...signedOutRow.props}
        accessibilityLabel={signedOutRow.label(
          provider === 'codex'
            ? getCodexAccountDisplayLabel(account, state.accounts)
            : getManagedAccountInlineLabel(account)
        )}
        // A signed-out account has no usage to show until it signs in again.
        detail={
          signedOut || api ? undefined : (
            <>
              <ProviderUsageWindows
                limits={usage}
                now={now}
                isFetching={isFetching}
                showEmptyWindows
              />
              {usage ? <UsageStatusNote limits={usage} /> : null}
            </>
          )
        }
        accessory={busyAccountId === account.id ? spinner : undefined}
        selected={isActive}
        onPress={
          offerSignIn && !api
            ? () => signIn.start({ provider, accountId: account.id })
            : switchBlocked || !selectionResolved || isActive || signedOut
              ? undefined
              : () => onSelect(provider, account.id)
        }
      />
    )
  }
  const apiAccounts = state.accounts.filter(isProviderApiAccount)
  return (
    <View>
      <SectionHeader title={agent} icon={<Icon size={14} />} first={provider === 'claude'} />
      <ListGroup>
        {/* A blocked row drops its press instead of dimming, so the picked one keeps full contrast. */}
        <ListRow
          key="default"
          title={t('accounts.screen.default', 'System default')}
          subtitle={
            target.runtime === 'wsl'
              ? wslRuntimeLabel(t, target.wslDistro)
              : t('accounts.screen.agentLogin', "Use the agent's own login")
          }
          detail={
            hasActiveProviderUsage(systemDefaultUsage.limits) ? (
              <ProviderUsageWindows
                limits={systemDefaultUsage.limits}
                now={now}
                isFetching={systemDefaultUsage.isFetching}
                showEmptyWindows
              />
            ) : undefined
          }
          accessory={busyAccountId === `${provider}:default` ? spinner : undefined}
          selected={systemDefaultSelected}
          onPress={
            switchBlocked || !selectionResolved || systemDefaultSelected
              ? undefined
              : () => onSelect(provider, null)
          }
        />
        {state.accounts.filter((row) => !isProviderApiAccount(row)).map(renderAccount)}
        {signIn.addRow(provider, state.accounts)}
        {resetCredit && codexResetSupported && codexResetReady ? (
          <CodexResetCreditAction
            key="codex-reset"
            summary={resetCredit}
            scopeLabel={codexResetScopeLabel}
            busy={codexResetting}
            disabled={codexResetting || busyAccountId !== null || !live}
            onPress={onConfirmCodexReset}
          />
        ) : null}
      </ListGroup>
      {apiAccounts.length > 0 && (
        <>
          <SectionHeader
            title={t('accounts.nativeCli.apiSection', '{{agent}} API configurations', { agent })}
          />
          <ListGroup>{apiAccounts.map(renderAccount)}</ListGroup>
        </>
      )}
    </View>
  )
}
