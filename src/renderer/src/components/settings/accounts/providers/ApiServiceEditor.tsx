// @protected-copy scope=file
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { useId, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import {
  ApiServiceAction,
  apiProtocols,
  type ApiProtocol,
  type ApiServiceSummary
} from '../../../../../../shared/rpc-contract/accounts/api-service'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { DialogFooter } from '../../../ui/dialog'
import { ApiServiceSelect, protocolNames } from './ApiServiceSelect'

const exampleEndpoints: Record<ApiProtocol, string> = {
  chat: 'https://api.example.com/v1',
  responses: 'https://api.example.com/v1',
  anthropic: 'https://api.example.com',
  gemini: 'https://api.example.com/v1beta'
}

const shortProtocolNames: Record<ApiProtocol, string> = {
  chat: 'Chat',
  responses: 'Responses',
  anthropic: 'Messages',
  gemini: 'Gemini'
}
type DraftKey = { id?: string; row: string; label: string; protocol?: ApiProtocol }
const newKey = (): DraftKey => ({ row: createBrowserUuid(), label: '' })

export function ApiServiceEditor({
  service,
  disabled,
  onClose,
  onSave
}: {
  service?: ApiServiceSummary
  disabled: boolean
  onClose: () => void
  onSave: (request: Extract<ApiServiceAction, { action: 'save' }>) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [keys, setKeys] = useState<DraftKey[]>(
    () => service?.keys.map((key) => ({ ...key, row: key.id })) ?? [newKey()]
  )
  const [endpoints, setEndpoints] = useState(service?.endpoints ?? {})
  const [invalid, setInvalid] = useState<string>()
  const configured = apiProtocols.filter((protocol) => endpoints[protocol]?.trim())
  const addresses = Object.fromEntries(
    configured.map((protocol) => [protocol, endpoints[protocol]?.trim()])
  )
  const needsReplacement = (key: DraftKey): boolean =>
    !!(
      key.id &&
      service &&
      (key.protocol !== service.keys.find((saved) => saved.id === key.id)?.protocol ||
        (key.protocol
          ? addresses[key.protocol] !== service.endpoints[key.protocol]
          : Object.values(addresses).some(
              (url) => url && !Object.values(service.endpoints).includes(url)
            )))
    )
  function updateKey(row: string, changes: Partial<DraftKey>): void {
    setKeys(keys.map((key) => (key.row === row ? { ...key, ...changes } : key)))
  }
  function save(form: HTMLFormElement): void {
    const data = new FormData(form)
    const result = ApiServiceAction.safeParse({
      action: 'save',
      previous: service && { id: service.id, revision: service.revision },
      label: data.get('label'),
      endpoints: addresses,
      keys: keys.map((key, index) => {
        const label =
          key.label.trim() ||
          t('accounts.apiServices.keyName', 'Key {{number}}', { number: index + 1 })
        const apiKey = String(data.get(key.row) ?? '').trim()
        return key.id && !apiKey ? { id: key.id, label } : { apiKey, label, protocol: key.protocol }
      }),
      models: service?.models ?? []
    })
    if (!result.success || result.data.action !== 'save') {
      setInvalid(
        t(
          'accounts.apiServices.invalid',
          'Enter a name, at least one HTTPS or local URL, and a valid key.'
        )
      )
      return
    }
    setInvalid(undefined)
    void onSave(result.data)
  }
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        save(event.currentTarget)
      }}
    >
      <fieldset disabled={disabled} className="grid min-w-0 gap-4">
        <div className="grid gap-1.5">
          <Label variant="dialog-field" htmlFor={id}>
            {t('accounts.apiServices.name', 'Provider name')}
          </Label>
          <Input
            id={id}
            name="label"
            required
            maxLength={120}
            defaultValue={service?.label}
            autoComplete="off"
          />
        </div>
        <div className="grid gap-2">
          <p className="text-xs text-muted-foreground">
            {t('accounts.apiServices.urls', 'Enter a base URL for each supported protocol.')}
          </p>
          {apiProtocols.map((protocol) => (
            <div key={protocol} className="grid min-w-0 gap-1.5">
              <Label variant="dialog-field" htmlFor={id + protocol}>
                {protocolNames[protocol]}
              </Label>
              <Input
                id={id + protocol}
                type="url"
                spellCheck={false}
                autoComplete="off"
                placeholder={exampleEndpoints[protocol]}
                value={endpoints[protocol] ?? ''}
                onChange={(event) => setEndpoints({ ...endpoints, [protocol]: event.target.value })}
              />
            </div>
          ))}
        </div>
        <div className="grid min-w-0 gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label variant="dialog-field">{t('accounts.apiServices.keys', 'API keys')}</Label>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={keys.length >= 128}
              onClick={() => setKeys([...keys, newKey()])}
            >
              <Plus />
              {t('accounts.apiServices.addKey', 'Add key')}
            </Button>
          </div>
          {keys.some(needsReplacement) && (
            <p role="status" className="text-xs text-muted-foreground">
              {t(
                'accounts.apiServices.reenter',
                'Re-enter keys when changing their address or protocol.'
              )}
            </p>
          )}
          {keys.map((key, index) => {
            const name = t('accounts.apiServices.keyName', 'Key {{number}}', { number: index + 1 })
            const required = !key.id || needsReplacement(key)
            return (
              <div key={key.row} className="grid min-w-0 gap-1.5 rounded-md border p-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Input
                    aria-label={name}
                    className="min-w-0 flex-1"
                    placeholder={name}
                    value={key.label}
                    maxLength={120}
                    onChange={(event) => updateKey(key.row, { label: event.target.value })}
                  />
                  <div className="w-1/2 min-w-0">
                    <ApiServiceSelect<ApiProtocol | 'all'>
                      compact
                      label={t('accounts.apiServices.protocol', 'Protocol')}
                      value={key.protocol ?? 'all'}
                      options={[
                        { value: 'all', label: t('accounts.apiServices.all', 'All protocols') },
                        ...apiProtocols.map((value) => ({
                          value,
                          label: shortProtocolNames[value]
                        }))
                      ]}
                      disabled={disabled}
                      onChange={(value) =>
                        updateKey(key.row, { protocol: value === 'all' ? undefined : value })
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={keys.length === 1}
                    aria-label={t('accounts.apiServices.removeKey', 'Remove {{name}}', {
                      name: key.label || name
                    })}
                    onClick={() => setKeys(keys.filter((item) => item.row !== key.row))}
                  >
                    <X />
                  </Button>
                </div>
                <Input
                  name={key.row}
                  type="password"
                  autoComplete="new-password"
                  required={required}
                  maxLength={4096}
                  aria-label={`${t('accounts.openCodeApi.key', 'API key')} · ${name}`}
                  placeholder={
                    required
                      ? t('accounts.openCodeApi.key', 'API key')
                      : t('accounts.apiServices.saved', 'Saved · enter a new key to replace')
                  }
                />
              </div>
            )
          })}
        </div>
      </fieldset>
      {invalid && (
        <p role="alert" className="text-xs text-destructive">
          {invalid}
        </p>
      )}
      <DialogFooter>
        <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={onClose}>
          {t('accounts.managedData.cancel', 'Cancel')}
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={
            disabled ||
            !configured.length ||
            keys.some((key) => key.protocol && !configured.includes(key.protocol))
          }
        >
          {t('accounts.apiServices.continue', 'Save and choose models')}
        </Button>
      </DialogFooter>
    </form>
  )
}
