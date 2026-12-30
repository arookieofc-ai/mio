import { useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TextTooltip } from '@/components/ui/tooltip'
import { basename } from '@/lib/path'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import type { CodeLocation } from '@/store/code-intelligence/code-intelligence-types'
import {
  activateWorkspaceReferenceSearch,
  closeWorkspaceReferenceSearch,
  matchesReferenceOwner,
  useWorkspaceReferenceSearches,
  type WorkspaceReferenceSearch
} from '@/store/code-intelligence/workspace-reference-search'
import {
  isWorkspacePanelCurrent,
  type WorkspacePanelRequest
} from '../workspace-panel/workspace-panel-state'
import { ReferencePreviewPane } from './ReferencePreviewPane'
import { referenceLocationKey, ReferenceResultsTree } from './ReferenceResultsTree'

function Results({
  search,
  request
}: {
  search: WorkspaceReferenceSearch
  request: WorkspacePanelRequest
}) {
  const t = useTranslate()
  const [filter, setFilter] = useState('')
  const [location, selectLocation] = useState<CodeLocation | null>(null)
  const { result } = search

  function open(selected: CodeLocation) {
    if (isWorkspacePanelCurrent(request)) {
      useCodeIntelligenceStore.getState().jumpToLocation(selected, search.origin)
    }
  }

  if (result.state === 'searching') {
    return (
      <p role="status" className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
        {t('ideReferences.searching', 'Finding references…')}
      </p>
    )
  }
  if (result.state === 'failed' || result.state === 'unavailable') {
    return (
      <p role="status" className="break-words px-3 py-2 text-xs text-muted-foreground">
        {result.state === 'failed'
          ? result.message
          : (result.message ??
            t('ideReferences.unavailable', 'The reference search was interrupted.'))}
      </p>
    )
  }
  return (
    <div className="@container/references flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1">
        {result.items.length > 0 && (
          <div className="min-w-36 max-w-xs flex-1">
            <Input
              type="search"
              density="compact"
              aria-label={t('ideReferences.filter', 'Filter references by file or line')}
              placeholder={t('ideReferences.filter', 'Filter references by file or line')}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value)
                selectLocation(null)
              }}
            />
          </div>
        )}
        <span className="text-xs text-muted-foreground" role="status">
          {result.incomplete
            ? t('ideReferences.partial', 'Partial results ({{total}})', {
                total: result.items.length
              })
            : t('ideReferences.count', 'Locations ({{total}})', { total: result.items.length })}
        </span>
      </div>
      {result.items.length ? (
        <div
          className={
            location
              ? 'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] @lg/references:grid-cols-2 @lg/references:grid-rows-1'
              : 'grid min-h-0 flex-1'
          }
        >
          <ReferenceResultsTree
            root={search.workspace.root}
            locations={result.items}
            filter={filter}
            selected={location}
            onPreview={selectLocation}
            onOpen={open}
          />
          {location && (
            <ReferencePreviewPane
              key={referenceLocationKey(location)}
              search={search}
              request={request}
              location={location}
              open={() => open(location)}
            />
          )}
        </div>
      ) : (
        <p className="p-3 text-xs text-muted-foreground">
          {t('ideReferences.empty', 'No references found.')}
        </p>
      )}
    </div>
  )
}

export default function WorkspaceReferences({ request }: { request: WorkspacePanelRequest }) {
  const t = useTranslate()
  const searches = useWorkspaceReferenceSearches(
    useShallow((state) =>
      state.searches.filter((search) => matchesReferenceOwner(search.owner, request))
    )
  )
  const active = searches[0]
  if (!active) {
    return (
      <p className="p-3 text-xs text-muted-foreground">
        {t('ideReferences.start', 'Run Find References from the editor to see results here.')}
      </p>
    )
  }
  const tabs = [...searches].sort((a, b) => a.id - b.id)
  const activeId = String(active.id)
  return (
    <Tabs
      value={activeId}
      onValueChange={(value) => activateWorkspaceReferenceSearch(Number(value))}
      className="min-h-0 flex-1"
    >
      <div className="flex shrink-0 items-center border-b border-border px-2">
        <div className="scrollbar-none min-w-0 overflow-x-auto">
          <TabsList size="sm" aria-label={t('ideReferences.searches', 'Reference searches')}>
            {tabs.map((tab) => (
              <TextTooltip
                key={tab.id}
                text={`${basename(tab.origin.filePath)}:${tab.origin.line}`}
              >
                <TabsTrigger value={String(tab.id)}>
                  <span className="max-w-32 truncate font-mono">
                    {tab.word || t('ideReferences.panel', 'References')}
                  </span>
                </TabsTrigger>
              </TextTooltip>
            ))}
          </TabsList>
        </div>
        <TextTooltip text={t('ideReferences.closeSearch', 'Close reference search')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            aria-label={t('ideReferences.closeSearch', 'Close reference search')}
            onClick={() => closeWorkspaceReferenceSearch(active.id)}
          >
            <X />
          </Button>
        </TextTooltip>
      </div>
      <TabsContent key={active.id} value={activeId} className="flex min-h-0 flex-col">
        <Results search={active} request={request} />
      </TabsContent>
    </Tabs>
  )
}
