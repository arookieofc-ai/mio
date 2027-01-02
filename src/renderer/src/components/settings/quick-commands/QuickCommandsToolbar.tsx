import type { Dispatch, SetStateAction } from 'react'
import { Plus, Search } from 'lucide-react'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { translateHostDisplayLabel } from '../../../runtime/hosts/display/execution-host-label'
import { QuickCommandsScopeFilter } from './QuickCommandsScopeFilter'

type QuickCommandsToolbarProps = {
  query: string
  setQuery: (query: string) => void
  hostOptions: readonly { id: ExecutionHostId; label: string; isDefaultLocalLabel?: boolean }[]
  showHostSelect: boolean
  selectedHostId: ExecutionHostId
  onHostChange: (hostId: ExecutionHostId) => void
  canAdd: boolean
  onAdd: () => void
  repos: readonly Repo[]
  effectiveSelection: ReadonlySet<string>
  showAll: boolean
  scopePopoverOpen: boolean
  setScopePopoverOpen: Dispatch<SetStateAction<boolean>>
  handleSelectAll: () => void
  toggleScope: (key: string) => void
}

export function QuickCommandsToolbar(props: QuickCommandsToolbarProps): React.JSX.Element {
  const { setQuery, onHostChange } = props
  const t = useTranslate()
  const searchLabel = t(
    'auto.components.settings.QuickCommandsToolbar.searchLabel',
    'Search commands'
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-52 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={props.query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={searchLabel}
          aria-label={searchLabel}
          className="h-8 pl-8 text-xs"
        />
      </div>

      <QuickCommandsScopeFilter
        repos={props.repos}
        effectiveSelection={props.effectiveSelection}
        showAll={props.showAll}
        scopePopoverOpen={props.scopePopoverOpen}
        setScopePopoverOpen={props.setScopePopoverOpen}
        handleSelectAll={props.handleSelectAll}
        toggleScope={props.toggleScope}
      />

      {props.showHostSelect ? (
        <Select
          value={props.selectedHostId}
          onValueChange={(value) => onHostChange(value as ExecutionHostId)}
        >
          <SelectTrigger
            id="quick-command-storage-host"
            size="sm"
            aria-label={t('auto.components.settings.QuickCommandsPane.89f7e57fcc', 'Saved on')}
            className="text-xs"
          >
            <span className="text-muted-foreground">
              {t('auto.components.settings.QuickCommandsPane.89f7e57fcc', 'Saved on')}
            </span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {props.hostOptions.map((host) => (
              <SelectItem key={host.id} value={host.id}>
                {translateHostDisplayLabel(host)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!props.canAdd}
        onClick={props.onAdd}
        className="ml-auto"
      >
        <Plus />
        {t('auto.components.settings.QuickCommandsPane.f8cf6fc086', 'Add command')}
      </Button>
    </div>
  )
}
