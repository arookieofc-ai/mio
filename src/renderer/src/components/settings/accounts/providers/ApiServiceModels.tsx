// @protected-copy scope=file
import { useId, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  apiProtocols,
  protocolAgents,
  type ApiAgent,
  type ApiProtocol,
  type ApiServiceSummary,
  type ApiServiceAction,
  type ApiServiceReply
} from '../../../../../../shared/rpc-contract/accounts/api-service'
import { OpenCodeProviderSettings } from '../../../../../../shared/rpc-contract/accounts/opencode-provider-params'
import { Button } from '../../../ui/button'
import { DialogFooter } from '../../../ui/dialog'
import { serviceName } from '../account-services'
import { ApiProviderModels } from './ApiProviderModels'
import { ApiServiceSelect, protocolNames } from './ApiServiceSelect'

export function ApiServiceModels({
  service,
  disabled,
  run,
  onApplied,
  onClose
}: {
  service: ApiServiceSummary
  disabled: boolean
  run: (request: ApiServiceAction) => Promise<ApiServiceReply | undefined>
  onApplied: (agent: ApiAgent) => void
  onClose: () => void
}): React.JSX.Element {
  const id = useId()
  const t = useTranslate()
  const [draft, setDraft] = useState(service.models.join('\n'))
  const [available, setAvailable] = useState<string[] | null>(null)
  const [message, setMessage] = useState('')
  const [listing, setListing] = useState(false)
  const [keyId, setKeyId] = useState(service.keys[0].id)
  const [selection, setSelection] = useState<ApiProtocol>()
  const [target, setTarget] = useState<ApiAgent>()
  const key = service.keys.find((item) => item.id === keyId) ?? service.keys[0]
  const protocols = apiProtocols.filter(
    (protocol) => service.endpoints[protocol] && (!key.protocol || key.protocol === protocol)
  )
  const protocol = selection && protocols.includes(selection) ? selection : protocols[0]
  const agents = protocolAgents[protocol]
  const agent = target && agents.includes(target) ? target : agents[0]
  const ref = { id: service.id, revision: service.revision }
  const connection = { ...ref, protocol, keyId: key.id }
  const models = [
    ...new Set(
      draft
        .split(/[\n,]/)
        .map((value) => value.trim())
        .filter(Boolean)
    )
  ]
  const valid = OpenCodeProviderSettings.shape.models.safeParse(models).success
  const changed = JSON.stringify(models) !== JSON.stringify(service.models)
  function resetProbe(): void {
    setMessage('')
    setAvailable(null)
  }
  async function listModels(): Promise<void> {
    setListing(true)
    resetProbe()
    const result = await run({ action: 'models', ...connection })
    setListing(false)
    setAvailable(result?.models ?? null)
  }
  async function probe(action: 'test' | 'detect', model: string): Promise<void> {
    setMessage('')
    const result = await run({ action, model, ...connection })
    if (result) {
      setMessage(
        result.protocols?.length
          ? t('accounts.apiServices.verified', '{{model}} responded over {{protocols}}', {
              model,
              protocols: result.protocols.map((value) => protocolNames[value]).join(', ')
            })
          : t(
              'accounts.apiServices.failedProbe',
              'No valid response for {{model}}. Check the URL, key and protocol.',
              { model }
            )
      )
    }
  }
  async function save(sync: boolean): Promise<void> {
    setMessage('')
    let revision = service.revision
    if (changed) {
      const result = await run({
        action: 'save',
        previous: ref,
        label: service.label,
        endpoints: service.endpoints,
        models,
        keys: service.keys.map(({ id, label }) => ({ id, label }))
      })
      const saved = result?.services?.find((item) => item.id === service.id)
      if (!saved) {
        return
      }
      revision = saved.revision
    }
    if (!sync) {
      onClose()
      return
    }
    const result = await run({ action: 'apply', ...connection, revision, agent })
    if (result?.serviceId === service.id) {
      onApplied(agent)
    }
  }

  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && !disabled) {
          void save(true)
        }
      }}
    >
      <fieldset className="grid min-w-0 gap-3" disabled={disabled}>
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <ApiServiceSelect
            label={t('accounts.openCodeApi.key', 'API key')}
            value={key.id}
            disabled={disabled}
            options={service.keys.map((item) => ({ value: item.id, label: item.label }))}
            onChange={(next) => {
              resetProbe()
              setKeyId(next)
            }}
          />
          <ApiServiceSelect
            label={t('accounts.apiServices.protocol', 'Protocol')}
            value={protocol}
            disabled={disabled}
            options={protocols.map((value) => ({ value, label: protocolNames[value] }))}
            onChange={(next) => {
              resetProbe()
              setSelection(next)
            }}
          />
        </div>
        <p className="wrap-anywhere text-xs text-muted-foreground">{service.endpoints[protocol]}</p>
        <ApiProviderModels
          id={id}
          models={draft}
          identifiers={models}
          available={available}
          testing={listing}
          invalid={!!models.length && !valid}
          saveDisabled={disabled}
          setModels={(value) => {
            setMessage('')
            setDraft(value)
          }}
          testConnection={listModels}
          onTestModel={(model) => void probe('test', model)}
        />
        {!!models.length && !valid && (
          <p role="alert" className="text-xs text-destructive">
            {t('accounts.openCodeApi.modelsError', 'Enter 1 to 1024 model IDs without spaces.')}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!key.protocol && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!valid}
              onClick={() => void probe('detect', models[0])}
            >
              {t('accounts.apiServices.detect', 'Detect protocols')}
            </Button>
          )}
          <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
            {t(
              'accounts.apiServices.probes',
              'Tests send short inference requests to this URL and may incur charges.'
            )}
          </p>
        </div>
        {message && (
          <p role="status" className="wrap-anywhere text-xs">
            {message}
          </p>
        )}
        <ApiServiceSelect
          label={t('accounts.apiServices.agent', 'Target agent')}
          value={agent}
          disabled={disabled}
          options={agents.map((value) => ({ value, label: serviceName(value) }))}
          onChange={setTarget}
        />
        <p className="text-xs text-muted-foreground">
          {t(
            'accounts.apiServices.scope',
            'Sync updates this provider’s configuration for {{agent}}. Switch to it under Agent configurations.',
            { agent: serviceName(agent) }
          )}
        </p>
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={disabled}>
          {t('accounts.directory.done', 'Done')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void save(false)}
          disabled={!valid || !changed || disabled}
        >
          {t('accounts.apiServices.saveModels', 'Save models')}
        </Button>
        <Button type="submit" size="sm" disabled={!valid || disabled}>
          {t('accounts.apiServices.sync', 'Sync to {{agent}}', { agent: serviceName(agent) })}
        </Button>
      </DialogFooter>
    </form>
  )
}
