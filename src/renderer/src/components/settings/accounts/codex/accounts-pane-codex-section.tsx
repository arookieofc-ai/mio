import { AlertTriangle, Download, KeyRound, Loader2, Plus, X } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Label } from '../../../ui/label'
import { OpenAIIcon } from '../../../status-bar/accounts/provider-icons'
import { CodexLoginLinkNotice } from './CodexLoginLinkNotice'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { ACCOUNTS_SECTION_IDS, getAccountsCodexSearchEntries } from '../accounts-search'
import { renderCodexSystemDefaultButton } from './accounts-pane-codex-system-default'
import { accountLocationDescription, canSignInFromPane } from '../scope/accounts-pane-runtime'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { renderCodexAccountRow } from './accounts-pane-codex-account-row'
import { signInCodexAccountOnHost } from '@/runtime/provider-accounts/sign-in/runtime-host-account-sign-in-client'
import { HostAccountSignInPrompt } from '../sign-in/HostAccountSignInPrompt'
import {
  accountAdditionShownInPrompt,
  cancelAccountAddition,
  trackAccountAddition
} from '../sign-in/account-add-cancel-target'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { ProviderAccountOrderList } from '../provider-account-order-list'
import { providerAccountMatchesView } from '../../../provider-accounts/provider-account-visibility'

export function renderCodexAccountsSection(
  model: AccountsPaneSectionModel,
  t: Translate = translate,
  intlLocale?: string
): React.JSX.Element {
  const {
    accountRuntime,
    accountRuntimeSentenceLabel,
    accountRuntimeUnavailable,
    accountVisibilityOptions,
    activeCodexAccountId,
    activeCodexAuthWarning,
    apiAccountsAvailable,
    codexAccounts,
    codexAction,
    codexConfigSync,
    codexConfigSyncWarning,
    isRemoteAccountScope,
    importMagpieApiAccounts,
    importMagpieCodexAccounts,
    openApiAccountEditor,
    remoteAccountScopeNotice,
    runCodexAccountAction,
    accountOwner,
    systemCodexMissingSignIn,
    visibleCodexAccounts,
    wslCapabilitiesLoading
  } = model
  const addDisabled = codexAction !== 'idle' || wslCapabilitiesLoading || accountRuntimeUnavailable
  const visibleApiCodexAccounts = codexAccounts.accounts.filter(
    (account) =>
      account.apiAccount === true &&
      providerAccountMatchesView(account, accountRuntime, accountVisibilityOptions)
  )
  return (
    <div key="codex-accounts" id={ACCOUNTS_SECTION_IDS.codex} className="scroll-mt-6">
      <SettingsGroup
        title={
          <span className="flex items-center gap-2">
            <OpenAIIcon size={16} />
            {t('auto.components.settings.AccountsPane.ef91cfa06b', 'Codex')}
          </span>
        }
        description={
          <>
            <span className="block">
              {t(
                'auto.components.settings.AccountsPane.cedfab35ab',
                'Optional. Mio can use your normal Codex login; add accounts only if you want quick switching in Mio.'
              )}
            </span>
            <span className="block">
              {isRemoteAccountScope
                ? t(
                    'auto.components.settings.AccountsPane.remoteScopeAuthContext',
                    'Each account keeps its own sign-in context on {{value0}}.',
                    { value0: accountRuntimeSentenceLabel }
                  )
                : t(
                    'auto.components.settings.AccountsPane.340d6f7a85',
                    'Each account keeps its own local sign-in context in Mio. Account auth stays on this device.'
                  )}
            </span>
          </>
        }
      >
        <SearchableSetting
          title={t('auto.components.settings.AccountsPane.bd16d363ed', 'Codex accounts')}
          description={t(
            'auto.components.settings.AccountsPane.d0d53b7eb0',
            'Manage which Codex account Mio uses for live rate limit fetching.'
          )}
          // Index every nested Codex control here so searches cannot render a matching header with an empty body.
          keywords={getAccountsCodexSearchEntries().flatMap((entry) => [
            entry.title,
            entry.description ?? '',
            ...(entry.keywords ?? [])
          ])}
          className="space-y-3 py-3"
        >
          {/* Keep a stable anchor for status-bar account-switcher deep links. */}
          {activeCodexAuthWarning ? (
            <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>
                {systemCodexMissingSignIn
                  ? t(
                      'auto.components.settings.AccountsPane.codexSystemDefaultNeedsSignIn',
                      'No Codex sign-in was found for {{value0}}.',
                      { value0: accountRuntimeSentenceLabel }
                    )
                  : activeCodexAccountId
                    ? t(
                        'auto.components.settings.AccountsPane.75ca9b718e',
                        'Codex reported that the active account needs a fresh sign-in. Re-authenticate it before starting new Codex sessions.'
                      )
                    : t(
                        'auto.components.settings.AccountsPane.e4a28e8894',
                        'Codex reported that the {{value0}} login needs a fresh sign-in. Sign in again before starting new Codex sessions.',
                        { value0: accountRuntimeSentenceLabel }
                      )}
              </span>
            </div>
          ) : null}
          {codexConfigSyncWarning ? (
            <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>
                {codexConfigSyncWarning === 'managed-home-unavailable'
                  ? t(
                      'auto.components.settings.AccountsPane.codexConfigSyncManagedHomeUnavailable',
                      'Mio could not read this account’s Codex files just now, so settings may not be syncing. This usually clears on its own — antivirus or a backup tool briefly locks them.'
                    )
                  : codexConfigSyncWarning === 'missing-source'
                    ? t(
                        'auto.components.settings.AccountsPane.codexConfigSyncMissingSource',
                        'Codex is still using the settings it last synced because {{value0}} is missing. Restore that file to resume syncing.',
                        { value0: codexConfigSync?.systemConfigPath ?? '' }
                      )
                    : codexConfigSyncWarning === 'blank-source'
                      ? t(
                          'auto.components.settings.AccountsPane.codexConfigSyncBlankSource',
                          'Codex is still using the settings it last synced because {{value0}} is empty. That is expected while a synced folder finishes downloading.',
                          { value0: codexConfigSync?.systemConfigPath ?? '' }
                        )
                      : t(
                          'auto.components.settings.AccountsPane.codexConfigSyncUnreadableSource',
                          "Codex is still using the settings it last synced because {{value0}} could not be read. Check that file's permissions.",
                          { value0: codexConfigSync?.systemConfigPath ?? '' }
                        )}
              </span>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <Label>{t('auto.components.settings.AccountsPane.94d351af4a', 'Accounts')}</Label>
              <p className="text-xs text-muted-foreground">
                {accountLocationDescription(
                  accountVisibilityOptions,
                  accountRuntimeSentenceLabel,
                  t
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="outline"
                size="xs"
                onClick={() =>
                  void runCodexAccountAction('adding', () =>
                    trackAccountAddition('codex', accountOwner, () =>
                      // Run remote login on the account owner rather than this device.
                      accountOwner.kind === 'environment'
                        ? signInCodexAccountOnHost(accountOwner)
                        : window.api.codexAccounts.add({
                            runtime: accountRuntime.runtime,
                            wslDistro: accountRuntime.wslDistro
                          })
                    )
                  )
                }
                disabled={addDisabled || !canSignInFromPane(accountVisibilityOptions)}
                className="gap-1.5"
              >
                {codexAction === 'adding' ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Plus className="size-3" />
                )}
                {t('auto.components.settings.AccountsPane.7e9977b560', 'Add account')}
              </Button>
              <Button
                variant="outline"
                size="xs"
                onClick={() => void importMagpieCodexAccounts()}
                disabled={addDisabled}
                className="gap-1.5"
              >
                <Download className="size-3" />
                {t('accounts.magpieCodexImport.action', 'Import Codex logins from Magpie')}
              </Button>
              {codexAction === 'adding' && !accountAdditionShownInPrompt('codex', accountOwner) ? (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    void cancelAccountAddition('codex', () =>
                      window.api.codexAccounts.cancelPendingLogin()
                    )
                  }
                  className="gap-1.5"
                >
                  <X />
                  {t('auto.components.settings.AccountsPane.dbb9626ed1', 'Cancel')}
                </Button>
              ) : null}
            </div>
          </div>
          {remoteAccountScopeNotice}
          {/* Local login links cannot describe the selected server’s sign-in. */}
          {isRemoteAccountScope ? (
            <HostAccountSignInPrompt
              owner={accountOwner}
              provider="codex"
              hostLabel={accountRuntimeSentenceLabel}
            />
          ) : (
            <CodexLoginLinkNotice />
          )}

          <div className="space-y-2">
            {renderCodexSystemDefaultButton(model, t)}
            {visibleCodexAccounts.length === 0 ? (
              <div className="rounded-md border border-dashed border-border/70 px-3 py-4 text-xs text-muted-foreground">
                {isRemoteAccountScope
                  ? t(
                      'auto.components.settings.AccountsPane.remoteEmptyCodexAccounts',
                      'No managed Codex accounts on {{value0}}. It uses its system default Codex login; add accounts on that server.',
                      { value0: accountRuntimeSentenceLabel }
                    )
                  : t(
                      'auto.components.settings.AccountsPane.b4c9450319',
                      "No managed Codex accounts for {{value0}}. Mio will use that environment's system default Codex login until you add one here.",
                      { value0: accountRuntimeSentenceLabel }
                    )}
              </div>
            ) : (
              <ProviderAccountOrderList
                key={model.accountOrderScopeKey}
                provider="codex"
                model={model}
                roster={visibleCodexAccounts}
                visible={visibleCodexAccounts}
                disabled={codexAction !== 'idle' || accountRuntimeUnavailable}
                renderAccount={(account) => renderCodexAccountRow(account, model, t, intlLocale)}
              />
            )}
          </div>
        </SearchableSetting>
      </SettingsGroup>
      {apiAccountsAvailable ? (
        <SettingsGroup
          title={t('accounts.apiProvider.codexTitle', 'Codex API accounts')}
          description={t(
            'accounts.apiProvider.codexDetails',
            'Codex connects directly to the Responses API using this /v1 root. The host saves the key in a private Codex configuration. Changes apply to new launches.'
          )}
        >
          <div className="flex items-center gap-1.5 py-3">
            <Button
              variant="outline"
              size="xs"
              onClick={() => openApiAccountEditor('codex')}
              disabled={addDisabled}
              className="gap-1.5"
            >
              <KeyRound className="size-3" />
              {t('accounts.openCodeApi.add', 'Add API account')}
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={() => void importMagpieApiAccounts('codex')}
              disabled={addDisabled}
              className="gap-1.5"
            >
              <Download className="size-3" />
              {t('accounts.magpieImport.action', 'Import Magpie API settings')}
            </Button>
          </div>
          <div className="space-y-2">
            {visibleApiCodexAccounts.length === 0 ? (
              <div className="rounded-md border border-dashed border-border/70 px-3 py-4 text-xs text-muted-foreground">
                {t('accounts.apiProvider.emptyCodex', 'No Codex API accounts.')}
              </div>
            ) : (
              visibleApiCodexAccounts.map((account) =>
                renderCodexAccountRow(account, model, t, intlLocale)
              )
            )}
          </div>
        </SettingsGroup>
      ) : null}
    </div>
  )
}
