import { AccountQuota } from '../AccountQuota'
import {
  isProviderApiAccount,
  type ClaudeRateLimitAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import { getManagedAccountPrimaryLabel } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { selectClaudeProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { signInClaudeAccountOnHost } from '@/runtime/provider-accounts/sign-in/runtime-host-account-sign-in-client'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import {
  canSignInFromPane,
  formatAccountTimestamp,
  getClaudeAccountRuntimeLabel,
  joinAccountDetails
} from '../scope/accounts-pane-runtime'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { canOfferClaudeSignInLink, withCopiedClaudeLink } from './claude-sign-in-link-menu'
import { AccountNameInlineEdit } from '../account-name-inline-edit'
import { AccountRowMoreMenu } from '../account-row-more-menu'
import { accountRowRename } from '../account-row-rename'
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
    apiAccountsAvailable,
    claudeAccountPlans,
    claudeAccounts,
    claudeAction,
    editApiAccount,
    isRemoteAccountScope,
    runClaudeAccountAction,
    setRemoveClaudeTarget
  } = model
  const isActive = providerAccountIsActiveInView(
    account,
    claudeAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const isApiAccount = isProviderApiAccount(account)
  const canReauthenticate = !isApiAccount && canSignInFromPane(accountVisibilityOptions)
  const canEditApiAccount =
    account.apiAccount === true && !account.apiServiceId && apiAccountsAvailable
  const isReauthing = claudeAction === `reauth:${account.id}`
  const isEditing = claudeAction === `edit:${account.id}`
  const isBusy = claudeAction !== 'idle' || accountRuntimeUnavailable
  const accountRuntimeView = getProviderAccountRuntime(account)
  const accountLabel = getManagedAccountPrimaryLabel(account)
  const rename = accountRowRename(model, { provider: 'claude', id: account.id })
  const AccountIdentity = rename.editing ? 'div' : 'button'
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
    <div
      key={account.id}
      data-saved-account-row
      className={`flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border px-3 py-2.5 text-left transition-colors ${
        isActive
          ? 'border-foreground/20 bg-accent/15'
          : 'border-border/70 hover:border-border hover:bg-accent/8'
      }`}
    >
      <AccountIdentity
        {...(!rename.editing && {
          type: 'button' as const,
          onClick: select,
          disabled: isBusy || (!isApiAccount && account.needsSignIn)
        })}
        className="flex min-w-0 flex-1 basis-36 flex-col gap-0.5 text-left disabled:cursor-default"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {rename.editing ? (
            <div className="min-w-0 text-sm font-medium">
              <AccountNameInlineEdit
                displayName={account.displayName}
                email={account.email}
                onSave={rename.save}
                onCancel={rename.cancel}
                t={t}
              />
            </div>
          ) : (
            <span className="min-w-0 wrap-anywhere text-sm font-medium">{accountLabel}</span>
          )}
          {isRemoteAccountScope ? (
            <Badge variant="referenceLabel" className="max-w-full">
              <span className="truncate">
                {getClaudeAccountRuntimeLabel(account, accountRuntime.label)}
              </span>
            </Badge>
          ) : null}
          {isActive ? (
            <Badge
              variant="outline"
              className="h-4 shrink-0 rounded px-1.5 text-[10px] font-medium leading-none text-foreground/80"
            >
              {t('auto.components.settings.AccountsPane.e74831fb6b', 'Active')}
            </Badge>
          ) : null}
        </div>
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
      </AccountIdentity>
      {!isApiAccount && !rename.editing && (
        <AccountQuota plans={claudeAccountPlans} id={account.id} slot={accountRuntimeView} />
      )}
      <div className="ml-auto flex max-w-full shrink-0 items-center justify-end gap-1">
        {isRemoteAccountScope &&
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
        ) : null}
        {!isApiAccount && account.needsSignIn
          ? canReauthenticate && (
              <Button
                variant="outline"
                size="xs"
                disabled={isBusy || rename.editing}
                onClick={() => void reauthenticate(false)}
              >
                {t('accounts.claude.signInAgain', 'Sign in again')}
              </Button>
            )
          : !isActive && (
              <Button
                variant="outline"
                size="xs"
                disabled={isBusy || rename.editing}
                onClick={select}
              >
                {t('accounts.directory.switch', 'Switch')}
              </Button>
            )}
        {canEditApiAccount && (
          <Button
            variant="ghost"
            size="xs"
            disabled={isBusy || rename.editing}
            aria-busy={isEditing}
            title={t('accounts.apiProvider.editAction', 'Edit API account')}
            onClick={() => void editApiAccount('claude', account.id)}
          >
            {t('accounts.openCodeApi.edit', 'Edit')}
          </Button>
        )}
        <AccountRowMoreMenu
          accountLabel={accountLabel}
          onRename={rename.start}
          renameDisabled={rename.editing || claudeAction === `remove:${account.id}`}
          renaming={rename.pending}
          signInAgainLabel={
            canReauthenticate ? t('accounts.claude.signInAgain', 'Sign in again') : undefined
          }
          onSignInAgain={canReauthenticate ? () => void reauthenticate(false) : undefined}
          editing={isEditing}
          onCopySignInLink={
            !isApiAccount &&
            !isRemoteAccountScope &&
            canOfferClaudeSignInLink(accountRuntimeView.runtime)
              ? () => void reauthenticate(true)
              : undefined
          }
          signingIn={isReauthing}
          actionsDisabled={isBusy}
          onRemove={() => {
            setRemoveClaudeTarget({
              id: account.id,
              runtime: accountRuntimeView
            })
          }}
          t={t}
        />
      </div>
    </div>
  )
}
