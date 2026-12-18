// @protected-copy scope=file
import { useId, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  OpenCodeProviderLabel,
  OpenCodeProviderSettings,
  OpenCodeProviderSaveParams,
  type OpenCodeProviderSave,
  type OpenCodeProviderSettings as OpenCodeProviderSettingsValue
} from '../../../../../../shared/rpc-contract/accounts/opencode-provider-params'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { Textarea } from '../../../ui/textarea'

export type ApiProvider = 'opencode' | 'claude' | 'codex'

export type ApiProviderAccountEdit = OpenCodeProviderSettingsValue & {
  accountId: string
  label: string
}

export function ApiProviderDialog<Result>({
  provider,
  account,
  onClose,
  onSaved,
  save,
  saveDisabled = false
}: {
  provider: ApiProvider
  account: ApiProviderAccountEdit | null
  onClose: () => void
  onSaved: (result: Result) => void
  save: (settings: OpenCodeProviderSave) => Promise<Result>
  saveDisabled?: boolean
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
  const isOpenCode = provider === 'opencode'

  async function submit(form: HTMLFormElement): Promise<void> {
    if (busy || saveDisabled) {
      return
    }
    const apiKey = String(new FormData(form).get('apiKey') ?? '').trim()
    if (!account && !OpenCodeProviderLabel.safeParse(label).success) {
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
      onSaved(await save(params.data))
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

  const title = account
    ? isOpenCode
      ? t('accounts.openCodeApi.editTitle', 'Edit OpenCode API account')
      : provider === 'claude'
        ? t('accounts.apiProvider.editClaudeTitle', 'Edit Claude API account')
        : t('accounts.apiProvider.editCodexTitle', 'Edit Codex API account')
    : isOpenCode
      ? t('accounts.openCodeApi.addTitle', 'Add OpenCode API account')
      : provider === 'claude'
        ? t('accounts.apiProvider.addClaudeTitle', 'Add Claude API account')
        : t('accounts.apiProvider.addCodexTitle', 'Add Codex API account')
  const description = isOpenCode
    ? t(
        'accounts.openCodeApi.details',
        'OpenCode connects directly to your OpenAI-compatible endpoint. The host saves the key in a private OpenCode configuration file. Changes apply to new launches.'
      )
    : provider === 'claude'
      ? t(
          'accounts.apiProvider.claudeDetails',
          'Claude connects directly to Anthropic Messages using this base host. The host saves the key in a private Claude configuration. Changes apply to new launches.'
        )
      : t(
          'accounts.apiProvider.codexDetails',
          'Codex connects directly to the Responses API using this /v1 root. The host saves the key in a private Codex configuration. Changes apply to new launches.'
        )
  const urlExample = isOpenCode
    ? t('accounts.openCodeApi.urlExample', 'https://api.example.com/v1')
    : provider === 'claude'
      ? t('accounts.apiProvider.claudeUrlExample', 'https://api.anthropic.com')
      : t('accounts.apiProvider.codexUrlExample', 'https://api.openai.com/v1')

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
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit(event.currentTarget)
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
                placeholder={urlExample}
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
              {account && needsKey ? (
                <p className="text-xs text-muted-foreground">
                  {t(
                    'accounts.openCodeApi.newKey',
                    'Enter a new API key when changing the base URL.'
                  )}
                </p>
              ) : null}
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
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClose}>
              {t('accounts.managedData.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={busy || saveDisabled}>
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
