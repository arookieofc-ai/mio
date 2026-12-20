import React, { useRef } from 'react'
import { flushSync } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { FileExplorerNameFilter } from './FileExplorerNameFilter'
import { SearchFilters } from '../content-search/SearchFilters'
import { SearchQueryRow } from '../content-search/SearchQueryRow'
import type { useFileSearchPanel } from '../content-search/useFileSearchPanel'
import { FileExplorerViewSwitch } from './FileExplorerViewSwitch'
import type { RightSidebarExplorerView } from '../../../../../../shared/ui-chrome/ui-chrome-types'

type FileExplorerQueryStripProps = {
  view: RightSidebarExplorerView
  onSelectView: (view: RightSidebarExplorerView) => void
  hidden?: boolean
  onClose?: () => void
  children: React.ReactNode
}

export function FileExplorerQueryStrip({
  view,
  onSelectView,
  hidden,
  onClose,
  children
}: FileExplorerQueryStripProps): React.JSX.Element {
  const t = useTranslate()
  const stripRef = useRef<HTMLDivElement>(null)
  const focusedQuery = (): HTMLInputElement | null =>
    stripRef.current?.querySelector<HTMLInputElement>('[data-explorer-query-input]:focus') ?? null

  const handleSelectView = (nextView: RightSidebarExplorerView): void => {
    if (!focusedQuery()) {
      onSelectView(nextView)
      return
    }

    // Commit visibility before focusing the other mounted query field.
    flushSync(() => onSelectView(nextView))
    stripRef.current
      ?.querySelector<HTMLInputElement>(`[data-explorer-query-input="${nextView}"]`)
      ?.focus({ preventScroll: true })
  }

  return (
    <div
      ref={stripRef}
      hidden={hidden}
      className="border-b border-border px-2 py-2"
      onPointerDownCapture={(event) => {
        if (
          event.button === 0 &&
          event.target instanceof Element &&
          event.target.closest('[data-slot="toggle-group"]') &&
          focusedQuery()
        ) {
          event.preventDefault()
        }
      }}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <FileExplorerViewSwitch view={view} onSelectView={handleSelectView} />
          </div>
          {onClose && (
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={t('auto.components.railPage.closeSearch', 'Close search')}
              onClick={onClose}
            >
              <X />
            </Button>
          )}
        </div>
        {children}
      </div>
    </div>
  )
}

export function FileExplorerSearch({
  searchPanel,
  nameFilter,
  ...strip
}: Omit<FileExplorerQueryStripProps, 'children'> & {
  searchPanel: ReturnType<typeof useFileSearchPanel>
  nameFilter: React.ComponentProps<typeof FileExplorerNameFilter>
}): React.JSX.Element {
  const { view, onClose } = strip
  const query = searchPanel.queryRowProps
  return (
    <FileExplorerQueryStrip {...strip}>
      {/* Keep both inputs mounted to preserve selection across view changes. */}
      <div className="relative min-h-8">
        <div hidden={view !== 'files'}>
          <FileExplorerNameFilter {...nameFilter} />
        </div>
        <div hidden={view !== 'search'}>
          <SearchQueryRow
            {...query}
            onKeyDown={(event) => {
              query.onKeyDown(event)
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                onClose?.()
              }
            }}
          />
          <SearchFilters key={searchPanel.activeWorktreeId} {...searchPanel.filtersProps} />
        </div>
      </div>
    </FileExplorerQueryStrip>
  )
}
