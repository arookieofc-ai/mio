import type { ReactNode } from 'react'
import type { Translate } from '@/i18n/use-translate'
import type {
  ClaudeManagedAccountSummary,
  CodexManagedAccountSummary
} from '../../../../../shared/agent-accounts/managed-account-types'
import { getManagedAccountPrimaryLabel } from '../../../../../shared/agent-accounts/managed-account-display-names'
import type { getProviderAccountRuntime } from '../../provider-accounts/provider-account-visibility'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import { AccountQuota } from './AccountQuota'
import { AccountNameInlineEdit } from './account-name-inline-edit'
import { AccountRowMoreMenu } from './account-row-more-menu'
import { accountRowRename } from './account-row-rename'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import { canSignInFromPane } from './scope/accounts-pane-runtime'

type ManagedAccountRowProps = {
  model: AccountsPaneSectionModel
  t: Translate
  accountRuntimeView: ReturnType<typeof getProviderAccountRuntime>
  runtimeLabel: string
  isApiAccount: boolean
  isActive: boolean
  needsSignIn?: boolean
  select: () => void
  reauthenticate: () => void
  children: ReactNode
} & (
  | {
      provider: 'claude'
      account: ClaudeManagedAccountSummary
      systemDefault: ReactNode
      onCopySignInLink?: () => void
    }
  | { provider: 'codex'; account: CodexManagedAccountSummary }
)

export function ManagedAccountRow(props: ManagedAccountRowProps): React.JSX.Element {
  const {
    model,
    t,
    provider,
    account,
    accountRuntimeView,
    isApiAccount,
    isActive,
    needsSignIn,
    select,
    reauthenticate
  } = props
  const action = provider === 'claude' ? model.claudeAction : model.codexAction
  const plans = provider === 'claude' ? model.claudeAccountPlans : model.codexAccountPlans
  const setRemoveTarget =
    provider === 'claude' ? model.setRemoveClaudeTarget : model.setRemoveCodexTarget
  const canReauthenticate = !isApiAccount && canSignInFromPane(model.accountVisibilityOptions)
  const canEditApiAccount =
    (provider === 'claude' ? account.apiAccount === true : isApiAccount) &&
    !account.apiServiceId &&
    model.apiAccountsAvailable
  const needsReauthentication = provider === 'codex' && needsSignIn
  const isReauthing = action === `reauth:${account.id}`
  const isEditing = action === `edit:${account.id}`
  const isRemoving = action === `remove:${account.id}`
  const isBusy = action !== 'idle' || model.accountRuntimeUnavailable
  const accountLabel = getManagedAccountPrimaryLabel(account)
  const rename = accountRowRename(model, { provider, id: account.id })
  const AccountIdentity = rename.editing ? 'div' : 'button'

  return (
    <div
      data-saved-account-row
      className={`flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border px-3 py-2.5 text-left transition-colors ${
        needsReauthentication
          ? 'border-destructive/50 bg-destructive/5'
          : isActive
            ? 'border-foreground/20 bg-accent/15'
            : 'border-border/70 hover:border-border hover:bg-accent/8'
      }`}
    >
      <AccountIdentity
        {...(!rename.editing && {
          type: 'button' as const,
          onClick: select,
          disabled: isBusy || (provider === 'claude' && needsSignIn)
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
          {model.isRemoteAccountScope ? (
            <Badge variant="referenceLabel" className="max-w-full">
              <span className="truncate">{props.runtimeLabel}</span>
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
        {props.children}
      </AccountIdentity>
      {!isApiAccount && !rename.editing && (
        <AccountQuota plans={plans} id={account.id} slot={accountRuntimeView} />
      )}

      <div className="ml-auto flex max-w-full shrink-0 items-center justify-end gap-1">
        {props.provider === 'claude' ? props.systemDefault : null}
        {needsSignIn
          ? canReauthenticate && (
              <Button
                variant="outline"
                size="xs"
                disabled={isBusy || rename.editing}
                onClick={() => void reauthenticate()}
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
            onClick={() => void model.editApiAccount(provider, account.id)}
          >
            {t('accounts.openCodeApi.edit', 'Edit')}
          </Button>
        )}
        <AccountRowMoreMenu
          accountLabel={accountLabel}
          onRename={rename.start}
          renameDisabled={rename.editing || isRemoving}
          renaming={rename.pending}
          signInAgainLabel={
            !canReauthenticate
              ? undefined
              : provider === 'claude'
                ? t('accounts.claude.signInAgain', 'Sign in again')
                : t('auto.components.settings.AccountsPane.8a0f870153', 'Re-authenticate')
          }
          editing={isEditing}
          signingIn={isReauthing}
          actionsDisabled={isBusy}
          onCopySignInLink={props.provider === 'claude' ? props.onCopySignInLink : undefined}
          onSignInAgain={!canReauthenticate ? undefined : reauthenticate}
          onRemove={() => {
            setRemoveTarget({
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
