import { ManagedAccountRow } from '../ManagedAccountRow'
import {
  isProviderApiAccount,
  type ClaudeRateLimitAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { selectClaudeProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { signInClaudeAccountOnHost } from '@/runtime/provider-accounts/sign-in/runtime-host-account-sign-in-client'
import { Button } from '../../../ui/button'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import {
  formatAccountTimestamp,
  getClaudeAccountRuntimeLabel,
  joinAccountDetails
} from '../scope/accounts-pane-runtime'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { canOfferClaudeSignInLink, withCopiedClaudeLink } from './claude-sign-in-link-menu'
import { getObservedAccountPlan } from '@/lib/provider-accounts/observed-account-plans'
import { formatClaudeMismatchedLogin } from '@/lib/provider-accounts/claude-account-label'

export function renderClaudeAccountRow(
  account: ClaudeRateLimitAccountsState['accounts'][number],
  model: AccountsPaneSectionModel,
  t: Translate = translate,
  intlLocale?: string
): React.JSX.Element {
  const {
    accountOwner,
    accountRuntime,
    accountRuntimeUnavailable,
    accountVisibilityOptions,
    claudeAccountPlans,
    claudeAccounts,
    claudeAction,
    isRemoteAccountScope,
    runClaudeAccountAction
  } = model
  const isActive = providerAccountIsActiveInView(
    account,
    claudeAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const isApiAccount = isProviderApiAccount(account)
  const isBusy = claudeAction !== 'idle' || accountRuntimeUnavailable
  const accountRuntimeView = getProviderAccountRuntime(account)
  const plan = isApiAccount
    ? null
    : getObservedAccountPlan(claudeAccountPlans, account.id, accountRuntimeView)
  // A named row keeps its sign-in email visible, most of all when it needs signing in.
  const namedEmail = account.displayName ? account.email : null
  const mismatchedLoginLabel = account.mismatchedLogin
    ? formatClaudeMismatchedLogin(account.mismatchedLogin, t)
    : null
  const reauthenticate = (copyLink: boolean): Promise<void> =>
    runClaudeAccountAction(
      `reauth:${account.id}`,
      () =>
        // A server's login runs there; its prompt in this section relays the link and code.
        accountOwner.kind === 'environment'
          ? signInClaudeAccountOnHost(accountOwner, account.id)
          : withCopiedClaudeLink(
              copyLink,
              window.api.claudeAccounts.reauthenticate({
                accountId: account.id,
                copyLink
              })
            ),
      accountRuntimeView
    )

  const select = () => {
    void runClaudeAccountAction(
      `select:${account.id}`,
      () =>
        selectClaudeProviderAccount(accountOwner, {
          accountId: account.id,
          ...accountRuntimeView
        }),
      accountRuntimeView
    )
  }
  return (
    <ManagedAccountRow
      key={account.id}
      provider="claude"
      account={account}
      model={model}
      t={t}
      accountRuntimeView={accountRuntimeView}
      runtimeLabel={getClaudeAccountRuntimeLabel(account, accountRuntime.label)}
      isApiAccount={isApiAccount}
      isActive={isActive}
      select={select}
      needsSignIn={!isApiAccount && account.needsSignIn}
      reauthenticate={() => void reauthenticate(false)}
      onCopySignInLink={
        !isApiAccount &&
        !isRemoteAccountScope &&
        canOfferClaudeSignInLink(accountRuntimeView.runtime)
          ? () => void reauthenticate(true)
          : undefined
      }
      systemDefault={
        isRemoteAccountScope &&
        isActive &&
        accountRuntimeView.runtime === 'wsl' &&
        accountRuntimeView.wslDistro ? (
          <Button
            variant="outline"
            size="xs"
            disabled={isBusy}
            className="min-w-0 shrink"
            onClick={() =>
              void runClaudeAccountAction(
                'select:system',
                () =>
                  selectClaudeProviderAccount(accountOwner, {
                    accountId: null,
                    ...accountRuntimeView
                  }),
                accountRuntimeView
              )
            }
          >
            <span className="truncate">
              {t('accounts.claude.systemDefaultNamed', 'System default: {{value0}}', {
                value0: getClaudeAccountRuntimeLabel(account)
              })}
            </span>
          </Button>
        ) : null
      }
    >
      <span className="truncate text-[11px] text-muted-foreground">
        {joinAccountDetails(
          isApiAccount
            ? [namedEmail, formatAccountTimestamp(account.lastAuthenticatedAt, intlLocale)]
            : account.needsSignIn
              ? [
                  namedEmail,
                  account.organizationName,
                  mismatchedLoginLabel
                    ? t(
                        'accounts.claude.signedInAsOther',
                        'Signed in as {{value0}} instead. Sign in again to use this account',
                        { value0: mismatchedLoginLabel }
                      )
                    : t('accounts.claude.signInRequired', 'Sign in again to use this account')
                ]
              : [
                  account.organizationName,
                  plan,
                  namedEmail,
                  formatAccountTimestamp(account.lastAuthenticatedAt, intlLocale)
                ]
        )}
      </span>
    </ManagedAccountRow>
  )
}
