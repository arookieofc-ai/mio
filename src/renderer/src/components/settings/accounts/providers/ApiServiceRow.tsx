// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'
import {
  apiProtocols,
  type ApiServiceSummary
} from '../../../../../../shared/rpc-contract/accounts/api-service'
import { Button } from '../../../ui/button'
import { protocolNames } from './ApiServiceSelect'

export type ApiServicePanel = {
  mode: 'edit' | 'models' | 'restore' | 'remove'
  service: ApiServiceSummary
}

export function ApiServiceRow({
  item,
  disabled,
  setPanel
}: {
  item: ApiServiceSummary
  disabled: boolean
  setPanel: (panel: ApiServicePanel) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div data-settings-row="" className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-medium" title={item.label}>
          {item.label}
        </p>
        <p className="wrap-anywhere text-xs text-muted-foreground">
          {apiProtocols
            .filter((protocol) => item.endpoints[protocol])
            .map((protocol) => protocolNames[protocol])
            .join(' · ')}
        </p>
        <p className="text-xs text-muted-foreground">
          {t('accounts.apiServices.count', '{{keys}} keys · {{models}} models', {
            keys: item.keys.length,
            models: item.models.length
          })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          variant="outline"
          size="xs"
          disabled={disabled}
          onClick={() => setPanel({ mode: 'models', service: item })}
        >
          {t('accounts.apiServices.models', 'Models and sync')}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled}
          onClick={() => setPanel({ mode: 'edit', service: item })}
        >
          {t('accounts.openCodeApi.edit', 'Edit')}
        </Button>
        {item.canRestore && (
          <Button
            variant="ghost"
            size="xs"
            disabled={disabled}
            onClick={() => setPanel({ mode: 'restore', service: item })}
          >
            {t('accounts.apiServices.undo', 'Restore')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled}
          onClick={() => setPanel({ mode: 'remove', service: item })}
        >
          {t('accounts.managedData.remove', 'Remove')}
        </Button>
      </div>
    </div>
  )
}
