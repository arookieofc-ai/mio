// @protected-copy scope=file
import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useMountedRef } from '@/hooks/useMountedRef'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { requireWslAccountDistro } from '@/lib/provider-accounts/account-runtime-label'
import type {
  ApiAgent,
  ApiServiceAction,
  ApiServiceReply,
  ApiServiceSummary
} from '../../../../../../shared/rpc-contract/accounts/api-service'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { LoadingSpinner } from '../../../ui/LoadingSpinner'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { serviceName } from '../account-services'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { ApiServiceEditor } from './ApiServiceEditor'
import { ApiServiceModels } from './ApiServiceModels'
import { ApiServiceRow, type ApiServicePanel } from './ApiServiceRow'

export function ApiServicesSection({
  model,
  query,
  blocked,
  revision,
  adding,
  onCloseAdd,
  onApplied
}: {
  model: AccountsPaneSectionModel
  query: string
  blocked: boolean
  revision: number
  adding: boolean
  onCloseAdd: () => void
  onApplied: (agent: ApiAgent) => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const listing = useRef(0)
  const [services, setServices] = useState<ApiServiceSummary[]>()
  const [panel, setPanel] = useState<ApiServicePanel>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [request] = useState(() => {
    const { accountOwner: owner, accountRuntime: runtime } = model
    const pairing =
      owner.kind === 'environment'
        ? captureRuntimeEnvironmentRequestRevision(owner.environmentId)
        : undefined
    return async (action: ApiServiceAction, signal?: AbortSignal) => {
      const target =
        runtime.runtime === 'wsl'
          ? { runtime: 'wsl' as const, wslDistro: requireWslAccountDistro(runtime.wslDistro) }
          : { runtime: 'host' as const, wslDistro: null }
      return callRuntimeRpc<ApiServiceReply>(
        owner,
        'accounts.apiServices',
        { target, request: action },
        {
          timeoutMs: 120000,
          signal,
          expectedEnvironmentPairingRevision: pairing,
          beforeSend: () => {
            if (!mounted.current || signal?.aborted) {
              throw new Error('Account target changed.')
            }
          }
        }
      )
    }
  })
  const unavailable = model.accountRuntimeUnavailable
  useEffect(() => {
    if (unavailable) {
      return
    }
    const sequence = ++listing.current
    const controller = new AbortController()
    const { signal } = controller
    void request({ action: 'list' }, signal)
      .then((reply) => {
        if (!signal.aborted && sequence === listing.current) {
          setServices(reply.services)
          setFailed(!reply.services)
        }
      })
      .catch(() => {
        if (!signal.aborted && sequence === listing.current) {
          setFailed(true)
        }
      })
    return () => controller.abort()
  }, [request, unavailable, revision, reload])
  const disabled = busy || blocked
  const service = panel?.service
  const visible = services?.filter((item) =>
    [
      item.label,
      ...item.models,
      ...item.keys.map((key) => key.label),
      ...Object.values(item.endpoints)
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  )
  function close(): void {
    setPanel(undefined)
    setError('')
    if (adding) {
      onCloseAdd()
    }
  }
  async function run(action: ApiServiceAction): Promise<ApiServiceReply | undefined> {
    setError('')
    setFeedback('')
    setBusy(true)
    const result = await request(action).catch(() => undefined)
    if (!mounted.current) {
      return undefined
    }
    setBusy(false)
    if (!result) {
      const reason =
        action.action === 'remove'
          ? t(
              'accounts.apiServices.removeFailed',
              'Remove the synced agent configurations first, then refresh and retry.'
            )
          : action.action === 'models'
            ? t(
                'accounts.directory.testError',
                'Could not load models. Check the URL and key, or enter model IDs manually.'
              )
            : action.action === 'apply'
              ? t(
                  'accounts.apiServices.applyFailed',
                  'Sync failed. Check the agent configuration for external edits and refresh the provider.'
                )
              : t(
                  'accounts.apiServices.error',
                  'Check the provider details, key restrictions and duplicate keys. Refresh if another client edited this provider.'
                )
      setError(reason)
      return undefined
    }
    if (result.services) {
      listing.current++
      setServices(result.services)
      setFailed(false)
    }
    return result
  }
  async function confirmChange(): Promise<void> {
    if (panel?.mode !== 'remove' && panel?.mode !== 'restore') {
      return
    }
    const result = await run({
      action: panel.mode,
      id: panel.service.id,
      revision: panel.service.revision
    })
    if (result) {
      close()
      if (result.failedAgents?.length) {
        setFeedback(
          t(
            'accounts.apiServices.partialRestore',
            'Provider restored. Check external changes and sync again for {{agents}}.',
            { agents: result.failedAgents.map(serviceName).join(', ') }
          )
        )
      } else if (result.restoredAgents?.length) {
        setFeedback(
          t('accounts.apiServices.restored', 'Restored the provider and synced {{agents}}.', {
            agents: result.restoredAgents.map(serviceName).join(', ')
          })
        )
      }
      if (result.restoredAgents?.[0]) {
        onApplied(result.restoredAgents[0])
      }
    }
  }
  const title = {
    edit: t('accounts.apiServices.edit', 'Edit provider'),
    models: t('accounts.apiServices.models', 'Models and sync'),
    remove: t('accounts.apiServices.remove', 'Remove provider'),
    restore: t('accounts.apiServices.restore', 'Restore previous version')
  }
  const prompt =
    panel?.mode === 'remove'
      ? t(
          'accounts.apiServices.confirmRemove',
          'Delete this provider and its saved keys on {{host}}? Remove synced agent configurations first.',
          { host: model.accountRuntime.label }
        )
      : panel?.mode === 'restore'
        ? t(
            'accounts.apiServices.confirmRestore',
            'Restore the previous URLs, keys and models and sync them to the agent profiles linked to that version?'
          )
        : model.accountRuntime.label
  return (
    <SettingsGroup
      title={t('accounts.apiServices.title', 'API providers')}
      action={
        <Button
          size="icon-xs"
          variant="ghost"
          disabled={disabled}
          aria-label={t('accounts.apiServices.refresh', 'Refresh providers')}
          onClick={() => setReload((value) => value + 1)}
        >
          <RefreshCw />
        </Button>
      }
    >
      {feedback && (
        <p className="py-2 text-xs" role="status">
          {feedback}
        </p>
      )}
      {failed || unavailable ? (
        <p role="alert" className="py-3 text-xs text-destructive">
          {t('accounts.apiServices.readError', 'Could not load API providers from {{host}}.', {
            host: model.accountRuntime.label
          })}
        </p>
      ) : !visible ? (
        <LoadingSpinner className="mx-auto my-3 size-4" />
      ) : !visible.length ? (
        <p className="py-3 text-xs text-muted-foreground">
          {query
            ? t('accounts.directory.empty', 'No matches')
            : t(
                'accounts.apiServices.empty',
                'Add a provider or import one from Magpie to choose models and sync them to an agent.'
              )}
        </p>
      ) : (
        visible.map((item) => (
          <ApiServiceRow key={item.id} item={item} disabled={disabled} setPanel={setPanel} />
        ))
      )}
      {(panel || adding) && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              close()
            }
          }}
        >
          <DialogContent size="form" surface="security" scrollable busy={busy}>
            <DialogHeader>
              <DialogTitle className="wrap-anywhere">
                {panel
                  ? `${title[panel.mode]} · ${panel.service.label}`
                  : t('accounts.apiServices.add', 'Add provider')}
              </DialogTitle>
              <DialogDescription>{prompt}</DialogDescription>
            </DialogHeader>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            {busy && <LoadingSpinner className="size-4" />}
            {panel?.mode === 'models' && service ? (
              <ApiServiceModels
                service={service}
                disabled={disabled}
                onClose={close}
                run={async (action) => {
                  const reply = await run(action)
                  const next = reply?.services?.find((item) => item.id === service.id)
                  if (next) {
                    setPanel({ mode: 'models', service: next })
                  }
                  return reply
                }}
                onApplied={(agent) => {
                  setFeedback(
                    t('accounts.apiServices.applied', 'Synced {{provider}} to {{agent}}.', {
                      provider: service.label,
                      agent: serviceName(agent)
                    })
                  )
                  close()
                  onApplied(agent)
                }}
              />
            ) : panel && (panel.mode === 'remove' || panel.mode === 'restore') ? (
              <DialogFooter>
                <Button variant="ghost" size="sm" disabled={busy} onClick={close}>
                  {t('accounts.managedData.cancel', 'Cancel')}
                </Button>
                <Button
                  variant={panel.mode === 'remove' ? 'destructive' : 'default'}
                  size="sm"
                  disabled={disabled}
                  onClick={() => void confirmChange()}
                >
                  {title[panel.mode]}
                </Button>
              </DialogFooter>
            ) : (
              <ApiServiceEditor
                service={service}
                disabled={disabled}
                onClose={close}
                onSave={async (action) => {
                  const result = await run(action)
                  const saved = result?.services?.find((item) => item.id === result.serviceId)
                  if (saved) {
                    if (adding) {
                      onCloseAdd()
                    }
                    setPanel({ mode: 'models', service: saved })
                  }
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </SettingsGroup>
  )
}
