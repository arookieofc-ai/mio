// @protected-copy scope=file
import { useId, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ManagedDataAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import {
  OpenCodeProviderLabel,
  OpenCodeProviderSettings,
  OpenCodeProviderSaveParams
} from '../../../../../../shared/rpc-contract/accounts/opencode-provider-params'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../../../ui/dialog'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { Textarea } from '../../../ui/textarea'

export type OpenCodeProviderEdit = OpenCodeProviderSettings & { accountId: string; label: string }

export function OpenCodeProviderDialog({
  target,
  account,
  onClose,
  onSaved
}: {
  target: RuntimeClientTarget
  account: OpenCodeProviderEdit | null
  onClose: () => void
  onSaved: (state: ManagedDataAccountsState) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [label, setLabel] = useState(account?.label ?? '')
  const [baseUrl, setBaseUrl] = useState(account?.baseUrl ?? '')
  const [models, setModels] = useState(account?.models.join('\n') ?? '')
  const [busy, setBusy] = useState(false)
  const [invalid, setInvalid] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const needsKey = !account || baseUrl.trim() !== account.baseUrl

  async function save(form: HTMLFormElement): Promise<void> {
    if (busy) {
      return
    }
    const apiKey = String(new FormData(form).get('apiKey') ?? '').trim()
    if (!OpenCodeProviderLabel.safeParse(label).success) {
      setInvalid('label')
      setError(
        t(
          'accounts.openCodeApi.nameError',
          'Enter an account name without braces or control characters.'
        )
      )
      return
    }
    const settings = OpenCodeProviderSettings.safeParse({
      baseUrl,
      models: [
        ...new Set(
          models
            .split(/[\n,]/)
            .map((model) => model.trim())
            .filter(Boolean)
        )
      ]
    })
    if (!settings.success) {
      const field = settings.error.issues[0].path[0]
      setInvalid(String(field))
      setError(
        field === 'baseUrl'
          ? t(
              'accounts.openCodeApi.urlError',
              'Use HTTPS or a local HTTP address without credentials, query parameters or a fragment.'
            )
          : t('accounts.openCodeApi.modelsError', 'Enter 1 to 64 model IDs without spaces.')
      )
      return
    }
    const params = OpenCodeProviderSaveParams.safeParse({
      ...settings.data,
      ...(account ? { accountId: account.accountId } : { label }),
      ...(apiKey ? { apiKey } : {})
    })
    if (!params.success || (needsKey && !apiKey)) {
      setInvalid('apiKey')
      setError(t('accounts.openCodeApi.keyError', 'Enter a valid API key for this address.'))
      return
    }
    setInvalid(null)
    setError(null)
    setBusy(true)
    try {
      const result = await callRuntimeRpc<ManagedDataAccountsState>(
        target,
        'accounts.openCodeProviderSave',
        params.data
      )
      onSaved(result)
    } catch {
      setError(
        t(
          'accounts.openCodeApi.saveError',
          'Could not save the account. Check the Mio host version and file permissions.'
        )
      )
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent size="form" surface="security" busy={busy} scrollable>
        <DialogHeader>
          <DialogTitle>
            {account
              ? t('accounts.openCodeApi.editTitle', 'Edit OpenCode API account')
              : t('accounts.openCodeApi.addTitle', 'Add OpenCode API account')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'accounts.openCodeApi.details',
              'OpenCode connects directly to your OpenAI-compatible endpoint. The host saves the key in a private OpenCode configuration file. Changes apply to new launches.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save(event.currentTarget)
          }}
          onChange={() => {
            setInvalid(null)
            setError(null)
          }}
        >
          <fieldset className="grid min-w-0 gap-3" disabled={busy}>
            <div className="grid gap-1.5">
              <Label variant="dialog-field" htmlFor={`${id}-name`}>
                {t('accounts.openCodeApi.name', 'Account name')}
              </Label>
              <Input
                id={`${id}-name`}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                disabled={!!account}
                maxLength={120}
                required
                aria-invalid={invalid === 'label'}
              />
            </div>
            <div className="grid gap-1.5">
              <Label variant="dialog-field" htmlFor={`${id}-url`}>
                {t('accounts.openCodeApi.url', 'Base URL')}
              </Label>
              <Input
                id={`${id}-url`}
                type="url"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                autoComplete="off"
                placeholder={t('accounts.openCodeApi.urlExample', 'https://api.example.com/v1')}
                spellCheck={false}
                maxLength={2048}
                required
                aria-invalid={invalid === 'baseUrl'}
              />
            </div>
            <div className="grid gap-1.5">
              <Label variant="dialog-field" htmlFor={`${id}-key`}>
                {t('accounts.openCodeApi.key', 'API key')}
              </Label>
              <Input
                id={`${id}-key`}
                type="password"
                name="apiKey"
                autoComplete="new-password"
                maxLength={4096}
                required={needsKey}
                aria-invalid={invalid === 'apiKey'}
                placeholder={
                  needsKey
                    ? undefined
                    : t('accounts.openCodeApi.keep', 'Leave blank to keep the saved key')
                }
              />
              {account && needsKey && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    'accounts.openCodeApi.newKey',
                    'Enter a new API key when changing the base URL.'
                  )}
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label variant="dialog-field" htmlFor={`${id}-models`}>
                {t('accounts.openCodeApi.models', 'Model IDs')}
              </Label>
              <Textarea
                id={`${id}-models`}
                variant="code"
                rows={3}
                spellCheck={false}
                value={models}
                onChange={(event) => setModels(event.target.value)}
                required
                aria-invalid={invalid === 'models'}
                aria-describedby={`${id}-hint`}
              />
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {t(
                  'accounts.openCodeApi.hint',
                  'Separate IDs with commas or new lines. The first model is the default.'
                )}
              </p>
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClose}>
              {t('accounts.managedData.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {account
                ? t('accounts.openCodeApi.save', 'Save changes')
                : t('accounts.openCodeApi.use', 'Add and select')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
