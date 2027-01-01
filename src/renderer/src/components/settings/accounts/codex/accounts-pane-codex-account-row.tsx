import { ManagedAccountRow } from '../ManagedAccountRow'
import {
  isProviderApiAccount,
  type CodexRateLimitAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getCodexAccountDisplayDetail } from '../../../../../../shared/agent-accounts/codex-account-display-label'
import { selectCodexProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { signInCodexAccountOnHost } from '@/runtime/provider-accounts/sign-in/runtime-host-account-sign-in-client'
import { getCodexAccountAuthWarning } from '../../../../../../shared/agent-accounts/codex/codex-account-auth-warning'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import { formatAccountTimestamp, getCodexAccountRuntimeLabel } from '../scope/accounts-pane-runtime'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { getObservedCodexAccountPlan } from '@/lib/provider-accounts/observed-account-plans'

export function renderCodexAccountRow(
  account: CodexRateLimitAccountsState['accounts'][number],
  model: AccountsPaneSectionModel,
  t: Translate = translate,
  intlLocale?: string
): React.JSX.Element {
  const {
    accountRuntime,
    accountVisibilityOptions,
    activeCodexAccountId,
    codexAccountPlans,
    codexAccounts,
    codexRateLimits,
    codexRateLimitTarget,
    isRemoteAccountScope,
    runCodexAccountAction,
    accountOwner
  } = model
  const isActive = providerAccountIsActiveInView(
    account,
    codexAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const isApiAccount = isProviderApiAccount(account)
  // Desktop rate-limit polls cannot describe remote-owned account auth.
  const accountAuthWarning =
    isRemoteAccountScope || isApiAccount
      ? null
      : getCodexAccountAuthWarning({
          limits: codexRateLimits,
          target: codexRateLimitTarget,
          runtime: accountRuntime,
          activeAccountId: activeCodexAccountId,
          accountId: account.id
        })
  const needsReauthentication = Boolean(accountAuthWarning)
  const accountDetail = isApiAccount
    ? null
    : getCodexAccountDisplayDetail(account, codexAccounts.accounts)
  const accountRuntimeView = getProviderAccountRuntime(account)
  const plan = isApiAccount
    ? null
    : getObservedCodexAccountPlan(codexAccountPlans, account, accountRuntimeView)

  const select = () => {
    void runCodexAccountAction(
      `select:${account.id}`,
      () =>
        selectCodexProviderAccount(accountOwner, {
          accountId: account.id,
          ...accountRuntimeView
        }),
      accountRuntimeView
    )
  }
  const reauthenticate = () => {
    void runCodexAccountAction(
      `reauth:${account.id}`,
      () =>
        accountOwner.kind === 'environment'
          ? signInCodexAccountOnHost(accountOwner, account.id)
          : window.api.codexAccounts.reauthenticate({
              accountId: account.id
            }),
      accountRuntimeView
    )
  }
  return (
    <ManagedAccountRow
      key={account.id}
      provider="codex"
      account={account}
      model={model}
      t={t}
      accountRuntimeView={accountRuntimeView}
      runtimeLabel={getCodexAccountRuntimeLabel(account, accountRuntime.label)}
      isApiAccount={isApiAccount}
      isActive={isActive}
      select={select}
      needsSignIn={needsReauthentication}
      reauthenticate={reauthenticate}
    >
      <div
        className={`flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] ${
          needsReauthentication ? 'text-destructive' : 'text-muted-foreground'
        }`}
      >
        {accountDetail ? (
          <>
            <span className="min-w-0 break-words">{accountDetail}</span>
            <span className="shrink-0 opacity-50">•</span>
          </>
        ) : null}
        {plan ? (
          <>
            <span className="shrink-0">{plan}</span>
            <span className="shrink-0 opacity-50">•</span>
          </>
        ) : null}
        {account.displayName ? (
          <>
            <span className="min-w-0 truncate">{account.email}</span>
            <span className="shrink-0 opacity-50">•</span>
          </>
        ) : null}
        {needsReauthentication ? (
          <span className="truncate">
            {t(
              'auto.components.settings.AccountsPane.3d245ef7d9',
              'Codex reported this sign-in is out of date'
            )}
          </span>
        ) : null}
        {needsReauthentication ? <span className="shrink-0 opacity-50">•</span> : null}
        <span className="shrink-0">
          {formatAccountTimestamp(account.lastAuthenticatedAt, intlLocale)}
        </span>
      </div>
    </ManagedAccountRow>
  )
}
