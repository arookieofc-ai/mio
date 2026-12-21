import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  ManagedDataAccountProvider,
  ManagedDataAccountSummary,
  ManagedDataAccountsState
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

type Snapshot = { opencode?: ManagedDataAccountsState; devin?: ManagedDataAccountsState }

async function readAccounts(
  target: RuntimeClientTarget,
  provider: ManagedDataAccountProvider,
  wslDistro: string | null | undefined,
  signal?: AbortSignal
): Promise<ManagedDataAccountsState | null> {
  if (wslDistro !== undefined) {
    return callRuntimeRpc(
      target,
      'accounts.wslData',
      {
        target: { runtime: 'wsl', wslDistro: requireWslAccountDistro(wslDistro) },
        request: { action: 'list', provider, background: Boolean(signal) }
      },
      { signal }
    )
  }
  const snapshot = await callRuntimeRpc<Snapshot>(target, 'accounts.listData', undefined, {
    signal
  })
  return snapshot[provider] ?? null
}

export function ManagedDataAccountsSection({
  provider,
  target,
  runtime,
  revision,
  unavailable = false
}: {
  provider: ManagedDataAccountProvider
  target: RuntimeClientTarget
  runtime: LocalAccountRuntime
  revision: number
  unavailable?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [state, setState] = useState<ManagedDataAccountsState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removeId, setRemoveId] = useState<string | null>(null)
  const [editor, setEditor] = useState<'new' | OpenCodeProviderEdit | null>(null)
  const [copied, setCopied] = useState(false)
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const wslDistro = runtime.runtime === 'wsl' ? (runtime.wslDistro ?? null) : undefined

  useEffect(() => {
    const controller = new AbortController()
    const requestTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    void readAccounts(requestTarget, provider, wslDistro, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) {
          setState(next)
          setError(null)
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      })
    return () => controller.abort()
  }, [provider, environmentId, wslDistro, revision])

  async function refresh(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      setState(await readAccounts(target, provider, wslDistro))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  async function mutate(action: 'select' | 'remove', accountId: string | null): Promise<void> {
    if (unavailable) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      setState(
        wslDistro !== undefined
          ? await callRuntimeRpc<ManagedDataAccountsState>(target, 'accounts.wslData', {
              target: { runtime: 'wsl', wslDistro: requireWslAccountDistro(wslDistro) },
              request: { action, provider, accountId }
            })
          : await callRuntimeRpc<ManagedDataAccountsState>(target, `accounts.${action}Data`, {
              provider,
              accountId
            })
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  async function editProvider(account: ManagedDataAccountSummary): Promise<void> {
    if (unavailable) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      const settings = await callRuntimeRpc<OpenCodeProviderSettings>(
        target,
        'accounts.openCodeProviderGet',
        { accountId: account.id }
      )
      setEditor({ ...settings, accountId: account.id, label: account.label })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
    setBusy(false)
  }

  const command = `mio account add --agent ${provider}`
  const writeDisabled = busy || unavailable
  return (
    <SettingsGroup
      title={
        provider === 'opencode'
          ? t('auto.lib.agent.catalog.e7a4ca5103', 'OpenCode')
          : t('auto.lib.agent.catalog.fc80296033', 'Devin')
      }
      description={
        wslDistro !== undefined
          ? t(
              'accounts.magpieAccounts.wsl',
              'These profiles apply to new sessions on the Mio host in {{distro}}.',
              { distro: wslDistro ?? runtime.label }
            )
          : provider === 'opencode'
            ? t(
                'accounts.openCodeApi.description',
                'Add an API account here or run the command on the Mio host to sign in. Your selection applies to new OpenCode launches on that host.'
              )
            : t(
                'accounts.managedData.description',
                'Add accounts by running this command in a terminal on the Mio host. Selection applies to new explicit agent launches on that host; direct SSH relay and Windows-hosted WSL launches use their own credentials.'
              )
      }
    >
      <div className="space-y-3 py-3">
        {wslDistro === undefined && <code className="text-xs">{command}</code>}
        <div className="flex flex-wrap gap-2">
          {provider === 'opencode' && state && wslDistro === undefined && (
            <Button
              variant="outline"
              size="sm"
              disabled={writeDisabled}
              onClick={() => setEditor('new')}
            >
              {t('accounts.openCodeApi.add', 'Add API account')}
            </Button>
          )}
          {wslDistro === undefined && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void window.api.ui
                  .writeClipboardText(command)
                  .then(() => setCopied(true))
                  .catch((cause: unknown) => setError(String(cause)))
              }}
            >
              {copied
                ? t('accounts.managedData.copied', 'Copied')
                : t('accounts.managedData.add', 'Copy setup command')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              void refresh()
            }}
          >
            {t('accounts.managedData.refresh', 'Refresh accounts')}
          </Button>
        </div>
        {!state && !error && (
          <p className="text-xs text-muted-foreground">
            {t(
              'accounts.managedData.upgrade',
              'If accounts do not appear, update or restart the Mio host.'
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      {state && (
        <>
          <div data-settings-row="" className="flex items-center justify-between gap-3 py-2">
            <span className="text-xs">{t('accounts.managedData.system', 'System default')}</span>
            <Button
              variant="ghost"
              size="xs"
              disabled={writeDisabled || state.activeAccountId === null}
              onClick={() => {
                void mutate('select', null)
              }}
            >
              {state.activeAccountId === null
                ? t('accounts.managedData.active', 'Active')
                : t('accounts.managedData.select', 'Select')}
            </Button>
          </div>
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
                    : account.integrations.join(', ')}
                  {account.credentialKind === 'api' && (
                    <> · {t('accounts.magpieAccounts.pluginKey', 'Plugin API key')}</>
                  )}
                  {account.needsSignIn && (
                    <> · {t('accounts.magpieAccounts.needsSignIn', 'Sign in again')}</>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {provider === 'opencode' && account.openCodeProvider && wslDistro === undefined && (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={writeDisabled}
                    onClick={() => void editProvider(account)}
                  >
                    {t('accounts.openCodeApi.edit', 'Edit')}
                  </Button>
                )}
                {state.activeAccountId === account.id ? (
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
                    {t('accounts.managedData.select', 'Select')}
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
          account={editor === 'new' ? null : editor}
          saveDisabled={unavailable}
          onClose={() => setEditor(null)}
          onSaved={(next) => {
            setState(next)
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
