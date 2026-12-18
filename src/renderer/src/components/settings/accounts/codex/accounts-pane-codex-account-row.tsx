import type { CodexRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getCodexAccountDisplayDetail } from '../../../../../../shared/agent-accounts/codex-account-display-label'
import { selectCodexProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { signInCodexAccountOnHost } from '@/runtime/provider-accounts/sign-in/runtime-host-account-sign-in-client'
import { Badge } from '../../../ui/badge'
import { getCodexAccountAuthWarning } from '../../../../../../shared/agent-accounts/codex/codex-account-auth-warning'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import {
  canSignInFromPane,
  formatAccountTimestamp,
  getCodexAccountRuntimeLabel
} from '../scope/accounts-pane-runtime'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { getManagedAccountPrimaryLabel } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { AccountNameInlineEdit } from '../account-name-inline-edit'
import { AccountRowMoreMenu } from '../account-row-more-menu'
import { accountRowRename } from '../account-row-rename'
import { getObservedCodexAccountPlan } from '@/lib/provider-accounts/observed-account-plans'

export function renderCodexAccountRow(
  account: CodexRateLimitAccountsState['accounts'][number],
  model: AccountsPaneSectionModel,
  t: Translate = translate,
  intlLocale?: string
): React.JSX.Element {
  const {
    accountRuntime,
    accountRuntimeUnavailable,
    accountVisibilityOptions,
    apiAccountsAvailable,
    activeCodexAccountId,
    codexAccountPlans,
    codexAccounts,
    codexAction,
    codexRateLimits,
    codexRateLimitTarget,
    editApiAccount,
    isRemoteAccountScope,
    runCodexAccountAction,
    setRemoveCodexTarget,
    accountOwner
  } = model
  const isActive = providerAccountIsActiveInView(
    account,
    codexAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const isApiAccount = account.apiAccount === true
  const canReauthenticate = !isApiAccount && canSignInFromPane(accountVisibilityOptions)
  const canEditApiAccount = isApiAccount && apiAccountsAvailable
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
  const plan = isApiAccount
    ? null
    : getObservedCodexAccountPlan(codexAccountPlans, account, getProviderAccountRuntime(account))
  const isReauthing = codexAction === `reauth:${account.id}`
  const isEditing = codexAction === `edit:${account.id}`
  const isRemoving = codexAction === `remove:${account.id}`
  const isBusy = codexAction !== 'idle' || accountRuntimeUnavailable
  const accountLabel = getManagedAccountPrimaryLabel(account)
  const accountRuntimeView = getProviderAccountRuntime(account)
  const rename = accountRowRename(model, { provider: 'codex', id: account.id })
  const AccountIdentity = rename.editing ? 'div' : 'button'

  return (
    <div
      key={account.id}
      data-saved-account-row
      className={`flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-left transition-colors ${
        needsReauthentication
          ? 'border-destructive/50 bg-destructive/5'
          : isActive
            ? 'border-foreground/20 bg-accent/15'
            : 'border-border/70 hover:border-border hover:bg-accent/8'
      }`}
    >
      <div className="flex w-full items-center justify-between gap-3 max-md:flex-col max-md:items-start">
        <AccountIdentity
          {...(!rename.editing && {
            type: 'button' as const,
            onClick: () => {
              void runCodexAccountAction(
                `select:${account.id}`,
                () =>
                  selectCodexProviderAccount(accountOwner, {
                    accountId: account.id,
                    ...accountRuntimeView
                  }),
                accountRuntimeView
              )
            },
            disabled: isBusy
          })}
          className="flex min-w-0 flex-1 flex-col gap-0.5 text-left disabled:cursor-default"
        >
          <div className="flex min-w-0 items-center gap-2">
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
              <span className="truncate text-sm font-medium">{accountLabel}</span>
            )}
            <Badge
              variant="outline"
              className="h-4 shrink-0 rounded px-1.5 text-[10px] font-medium leading-none text-foreground/70"
            >
              {getCodexAccountRuntimeLabel(account, accountRuntime.label)}
            </Badge>
            {isApiAccount ? (
              <Badge variant="referenceLabel">
                {t('accounts.apiProvider.badge', 'API account')}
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
            {needsReauthentication ? (
              <Badge
                variant="destructive"
                className="h-4 shrink-0 rounded px-1.5 text-[10px] font-medium leading-none"
              >
                {t('auto.components.settings.AccountsPane.589eba1eee', 'Needs re-auth')}
              </Badge>
            ) : null}
          </div>
          <div
            className={`flex min-w-0 items-center gap-1.5 text-[11px] max-sm:flex-wrap ${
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
        </AccountIdentity>

        <div className="flex shrink-0 justify-end max-md:w-full">
          <AccountRowMoreMenu
            accountLabel={accountLabel}
            onRename={rename.start}
            renameDisabled={rename.editing || isRemoving}
            renaming={rename.pending}
            signInAgainLabel={
              !canReauthenticate
                ? undefined
                : t('auto.components.settings.AccountsPane.8a0f870153', 'Re-authenticate')
            }
            onEdit={canEditApiAccount ? () => void editApiAccount('codex', account.id) : undefined}
            editLabel={
              canEditApiAccount
                ? t('accounts.apiProvider.editAction', 'Edit API account')
                : undefined
            }
            editing={isEditing}
            signingIn={isReauthing}
            actionsDisabled={isBusy}
            onSignInAgain={
              !canReauthenticate
                ? undefined
                : () => {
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
            }
            onRemove={() => {
              setRemoveCodexTarget({
                id: account.id,
                runtime: accountRuntimeView
              })
            }}
            t={t}
          />
        </div>
      </div>
    </div>
  )
}
