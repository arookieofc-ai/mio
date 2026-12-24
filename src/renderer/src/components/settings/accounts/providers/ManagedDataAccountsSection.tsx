import { RefreshCw, Plus } from 'lucide-react'
import { ServiceIcon } from '../AccountServicePicker'
import { serviceName, serviceId as loginService } from '../account-services'
import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  isNativeCliAccountProvider,
  type ManagedDataAccountProvider,
  type ManagedDataAccountSummary,
  type ManagedDataAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import type { OpenCodeProviderSettings } from '../../../../../../shared/rpc-contract/accounts/opencode-provider-params'
import { OpenCodeProviderDialog, type OpenCodeProviderEdit } from './OpenCodeProviderDialog'
import { Button } from '../../../ui/button'
import { Badge } from '../../../ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../../../ui/dialog'
import { SettingsGroup } from '../../section-layout/SettingsGroup'

export function ManagedDataAccountsSection({
  provider,
  target,
  runtime,
  serviceId,
  state,
  loading,
  busy,
  setBusy,
  onRefresh,
  onAdd,
  onRenew,
  onUpdated,
  api,
  unavailable = false
}: {
  provider: ManagedDataAccountProvider
  target: RuntimeClientTarget
  runtime: LocalAccountRuntime
  serviceId: string
  state?: ManagedDataAccountsState
  loading: boolean
  busy: boolean
  setBusy: (busy: boolean) => void
  onRefresh: () => void
  onAdd: () => void
  onRenew: (id: string, label: string, accountId?: string) => void
  onUpdated: (state: ManagedDataAccountsState) => void
  api: boolean
  unavailable?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [rpcOptions] = useState(() => ({
    expectedEnvironmentPairingRevision:
      target.kind === 'environment'
        ? captureRuntimeEnvironmentRequestRevision(target.environmentId)
        : undefined
  }))
  const [error, setError] = useState<string | null>(null)
  const [removeId, setRemoveId] = useState<string | null>(null)
  const [editor, setEditor] = useState<OpenCodeProviderEdit | null>(null)
  const wslDistro = runtime.runtime === 'wsl' ? (runtime.wslDistro ?? null) : undefined

  async function mutate(action: 'select' | 'remove', accountId: string | null): Promise<void> {
    if (writeDisabled) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      onUpdated(
        wslDistro !== undefined
          ? await callRuntimeRpc<ManagedDataAccountsState>(
              target,
              'accounts.wslData',
              {
                target: { runtime: 'wsl', wslDistro: requireWslAccountDistro(wslDistro) },
                request: { action, provider, accountId }
              },
              rpcOptions
            )
          : await callRuntimeRpc<ManagedDataAccountsState>(
              target,
              `accounts.${action}Data`,
              {
                provider,
                accountId
              },
              rpcOptions
            )
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  async function editProvider(account: ManagedDataAccountSummary): Promise<void> {
    if (writeDisabled) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      const settings =
        wslDistro !== undefined
          ? await callRuntimeRpc<OpenCodeProviderSettings>(
              target,
              'accounts.wslData',
              {
                target: { runtime: 'wsl', wslDistro: requireWslAccountDistro(wslDistro) },
                request: { action: 'getOpenCodeProvider', accountId: account.id }
              },
              rpcOptions
            )
          : await callRuntimeRpc<OpenCodeProviderSettings>(
              target,
              'accounts.openCodeProviderGet',
              {
                accountId: account.id
              },
              rpcOptions
            )
      setEditor({ ...settings, accountId: account.id, label: account.label })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    setBusy(false)
  }

  const writeDisabled = busy || unavailable || loading
  return (
    <SettingsGroup
      title={
        <span className="flex items-center gap-2">
          <ServiceIcon id={serviceId} />
          {serviceName(serviceId)}
        </span>
      }
      description={
        provider === 'opencode'
          ? t(
              'accounts.directory.opencodeScope',
              'Select one profile for new OpenCode sessions on {{host}}.',
              { host: runtime.label }
            )
          : t(
              'accounts.directory.sessionScope',
              'New {{service}} sessions on {{host}} use this account.',
              {
                service: serviceName(provider),
                host: runtime.label
              }
            )
      }
      wrapAction
      action={
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon-xs"
            title={t('accounts.managedData.refresh', 'Refresh accounts')}
            aria-label={t('accounts.managedData.refresh', 'Refresh accounts')}
            disabled={busy || loading}
            onClick={onRefresh}
          >
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
          </Button>
          {!api && (
            <Button size="xs" variant="outline" disabled={writeDisabled} onClick={onAdd}>
              <Plus />
              {t('auto.components.settings.AccountsPane.7e9977b560', 'Add account')}
            </Button>
          )}
        </div>
      }
    >
      {!state && !loading && (
        <p className="py-3 text-xs text-muted-foreground">
          {t(
            'accounts.managedData.upgrade',
            'If accounts do not appear, update or restart the Mio host.'
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {state && (
        <>
          {!api && (serviceId === provider || state.accounts.length > 0) && (
            <div data-settings-row="" className="flex items-center justify-between gap-3 py-2">
              <span className="text-xs">{t('accounts.managedData.system', 'System default')}</span>
              <Button
                variant="ghost"
                size="xs"
                disabled={writeDisabled || state.activeAccountId === null}
                onClick={() => void mutate('select', null)}
              >
                {state.activeAccountId === null
                  ? t('accounts.managedData.active', 'Active')
                  : t('accounts.managedData.select', 'Select')}
              </Button>
            </div>
          )}
          {!state.accounts.length && (
            <p className="py-4 text-xs text-muted-foreground">
              {api
                ? t('accounts.directory.noApis', 'No API configurations yet.')
                : t('accounts.directory.noLogins', 'No saved logins for {{service}}.', {
                    service: serviceName(serviceId)
                  })}
            </p>
          )}
          {state.accounts.map((account) => (
            <div
              key={account.id}
              data-settings-row=""
              className="flex items-center justify-between gap-3 py-2"
            >
              <div className="min-w-0 space-y-1 wrap-anywhere">
                <span className="text-xs">{account.label}</span>
                <p className="text-xs text-muted-foreground">
                  {account.openCodeProvider
                    ? t('accounts.openCodeApi.key', 'API key')
                    : account.integrations.map(serviceName).join(', ')}
                  {api && !account.apiServiceId && account.credentialKind === 'api' && (
                    <> · {t('accounts.magpieAccounts.pluginKey', 'Plugin API key')}</>
                  )}
                  {account.needsSignIn && (
                    <> · {t('accounts.magpieAccounts.needsSignIn', 'Sign in again')}</>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {provider === 'opencode' && account.openCodeProvider && !account.apiServiceId && (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={writeDisabled}
                    onClick={() => void editProvider(account)}
                  >
                    {t('accounts.openCodeApi.edit', 'Edit')}
                  </Button>
                )}
                {!api && isNativeCliAccountProvider(provider) && !account.needsSignIn && (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={writeDisabled}
                    onClick={() => onRenew(provider, account.label, account.id)}
                  >
                    {t('accounts.claude.signInAgain', 'Sign in again')}
                  </Button>
                )}
                {account.needsSignIn &&
                (isNativeCliAccountProvider(provider) ||
                  provider === 'gemini' ||
                  (provider === 'opencode' && account.integrations[0] === 'opencode' && !api)) ? (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={writeDisabled}
                    onClick={() => onRenew(provider, account.label, account.id)}
                  >
                    {t('accounts.claude.signInAgain', 'Sign in again')}
                  </Button>
                ) : account.needsSignIn ? (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={writeDisabled}
                    onClick={() =>
                      account.magpieSourceId
                        ? onRenew(loginService(account.integrations[0] ?? serviceId), account.label)
                        : onAdd()
                    }
                  >
                    {account.magpieSourceId
                      ? t('accounts.magpieAccounts.title', 'Import from Magpie')
                      : t('accounts.claude.signInAgain', 'Sign in again')}
                  </Button>
                ) : state.activeAccountId === account.id ? (
                  <Badge variant="secondary">{t('accounts.managedData.active', 'Active')}</Badge>
                ) : (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={writeDisabled}
                    onClick={() => {
                      void mutate('select', account.id)
                    }}
                  >
                    {t('accounts.directory.switch', 'Switch')}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={writeDisabled}
                  onClick={() => setRemoveId(account.id)}
                >
                  {t('accounts.managedData.remove', 'Remove')}
                </Button>
              </div>
            </div>
          ))}
        </>
      )}
      {editor && (
        <OpenCodeProviderDialog
          target={target}
          account={editor}
          runtime={runtime}
          saveDisabled={unavailable}
          onClose={() => setEditor(null)}
          onSaved={(next) => {
            onUpdated(next)
            setError(null)
            setEditor(null)
          }}
        />
      )}
      <Dialog
        open={removeId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoveId(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('accounts.managedData.removeTitle', 'Remove managed account?')}
            </DialogTitle>
            <DialogDescription>
              {t(
                'accounts.managedData.removeDescription',
                'Stop agents using this profile first. Removal deletes its saved credentials and conversation data. Your system login stays unchanged.'
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveId(null)}>
              {t('accounts.managedData.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={writeDisabled}
              onClick={() => {
                const id = removeId
                setRemoveId(null)
                if (id) {
                  void mutate('remove', id)
                }
              }}
            >
              {t('accounts.managedData.remove', 'Remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsGroup>
  )
}
