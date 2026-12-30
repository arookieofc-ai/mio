import { useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatToolIcon } from '../lines/NativeChatToolIcon'
import {
  NATIVE_CHAT_TOOL_CALLS_INSPECTOR_STATUS_CLASS,
  NativeChatToolCallDetail,
  NativeChatToolCallSortHeader,
  nativeChatToolCallsInspectorDuration,
  nativeChatToolCallsInspectorFilterLabel,
  nativeChatToolCallsInspectorStatusLabel
} from './NativeChatToolCallDetail'
import {
  buildNativeChatToolCallsInspectorEntries,
  filterNativeChatToolCallsInspectorEntries,
  nativeChatToolCallsInspectorCounts,
  resolveNativeChatToolCallsInspectorSelection,
  sortNativeChatToolCallsInspectorEntries,
  type NativeChatToolCallsInspectorDirection,
  type NativeChatToolCallsInspectorFilter,
  type NativeChatToolCallsInspectorSort
} from './native-chat-tool-calls-inspector-model'
import { NativeChatToolActivityMatrix } from './NativeChatToolActivityMatrix'
import {
  filterNativeChatToolActivityEntries,
  type NativeChatToolActivityFilter
} from './native-chat-tool-activity-model'

/** A read-only index of one run's calls: what the provider reported, nothing inferred. */
export function NativeChatToolCallsInspector({
  blocks,
  open,
  onOpenChange
}: {
  blocks: readonly NativeChatBlock[]
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [filter, setFilter] = useState<NativeChatToolCallsInspectorFilter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<NativeChatToolCallsInspectorSort>('order')
  const [direction, setDirection] = useState<NativeChatToolCallsInspectorDirection>('asc')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [activityFilter, setActivityFilter] = useState<NativeChatToolActivityFilter | null>(null)
  const entries = useMemo(() => buildNativeChatToolCallsInspectorEntries(blocks), [blocks])
  const activityEntries = useMemo(
    () => filterNativeChatToolActivityEntries(entries, activityFilter),
    [activityFilter, entries]
  )
  const counts = useMemo(
    () => nativeChatToolCallsInspectorCounts(activityEntries),
    [activityEntries]
  )
  const visible = useMemo(() => {
    const filtered = filterNativeChatToolCallsInspectorEntries(activityEntries, filter, query)
    return sortNativeChatToolCallsInspectorEntries(filtered, sort, direction)
  }, [activityEntries, direction, filter, query, sort])
  // Resolve the stored selection against the current rows; a filtered-out row never stays open.
  const selected =
    selectedId === null ? null : (visible.find((entry) => entry.id === selectedId) ?? null)

  const retainSelection = (
    nextFilter: NativeChatToolCallsInspectorFilter,
    nextQuery: string,
    nextActivity: NativeChatToolActivityFilter | null
  ): void => {
    if (selectedId === null) {
      return
    }
    const candidates = entries.filter((entry) => entry.id === selectedId)
    setSelectedId(
      resolveNativeChatToolCallsInspectorSelection(
        selectedId,
        filterNativeChatToolCallsInspectorEntries(
          filterNativeChatToolActivityEntries(candidates, nextActivity),
          nextFilter,
          nextQuery
        )
      )
    )
  }
  const updateFilter = (next: NativeChatToolCallsInspectorFilter): void => {
    setFilter(next)
    retainSelection(next, query, activityFilter)
  }
  const updateQuery = (next: string): void => {
    setQuery(next)
    retainSelection(filter, next, activityFilter)
  }
  const updateActivityFilter = (next: NativeChatToolActivityFilter | null): void => {
    const resolved = next?.kind === null && next.outcome === null ? null : next
    setActivityFilter(resolved)
    retainSelection(filter, query, resolved)
  }
  const sortBy = (column: NativeChatToolCallsInspectorSort): void => {
    if (sort === column) {
      setDirection(direction === 'asc' ? 'desc' : 'asc')
      return
    }
    setSort(column)
    setDirection(column === 'name' || column === 'order' ? 'asc' : 'desc')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="@container flex max-h-[min(38rem,calc(100dvh-3rem))] flex-col"
        size="list"
      >
        <DialogHeader>
          <DialogTitle size="compact">
            {t('components.native-chat.tool.inspector.title', 'Tool calls')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'components.native-chat.tool.inspector.description',
              'Every call in this run, with the arguments and output it reported.'
            )}
          </DialogDescription>
        </DialogHeader>
        <NativeChatToolActivityMatrix
          entries={entries}
          filter={activityFilter}
          onFilterChange={updateActivityFilter}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <SegmentedControl
            value={filter}
            ariaLabel={t('components.native-chat.tool.inspector.filters.label', 'Filter calls')}
            selectionMode="toggleable"
            size="xs"
            wrap
            onValueChange={updateFilter}
            options={(['all', 'failed', 'mcp', 'files', 'commands'] as const).map((item) => ({
              value: item,
              label: nativeChatToolCallsInspectorFilterLabel(item, t),
              count: counts[item]
            }))}
          />
          <div className="relative ml-auto min-w-40 flex-1 @sm:flex-none">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder={t('components.native-chat.tool.inspector.search', 'Search calls')}
              aria-label={t('components.native-chat.tool.inspector.search', 'Search calls')}
              density="compact"
              inset="leadingIcon"
              className="w-full @sm:w-44"
            />
          </div>
        </div>
        <div
          className="min-h-24 flex-1 overflow-auto rounded-lg border border-border/60 bg-card/30 scrollbar-sleek"
          data-native-chat-tool-calls-inspector
        >
          <table className="w-full min-w-full border-collapse text-left text-sm @sm:min-w-[26rem]">
            <thead className="sticky top-0 z-10 border-b border-border/60 bg-muted/80 text-muted-foreground backdrop-blur-sm">
              <tr>
                <NativeChatToolCallSortHeader
                  column="order"
                  label={t('components.native-chat.tool.inspector.order', 'Order')}
                  sort={sort}
                  direction={direction}
                  onSort={sortBy}
                  className="hidden w-14 py-1.5 pl-2 pr-1 @sm:table-cell"
                />
                <NativeChatToolCallSortHeader
                  column="name"
                  label={t('components.native-chat.tool.inspector.name', 'Name')}
                  sort={sort}
                  direction={direction}
                  onSort={sortBy}
                  className="py-1.5 pl-1.5 pr-1 @sm:pl-1"
                />
                <NativeChatToolCallSortHeader
                  column="status"
                  label={t('components.native-chat.tool.inspector.statusLabel', 'Status')}
                  sort={sort}
                  direction={direction}
                  onSort={sortBy}
                  className="w-20 py-1.5 px-1 @sm:w-28"
                />
                <NativeChatToolCallSortHeader
                  column="duration"
                  label={t('components.native-chat.tool.inspector.duration', 'Duration')}
                  sort={sort}
                  direction={direction}
                  onSort={sortBy}
                  align="end"
                  className="w-16 py-1.5 pl-1 pr-2 @sm:w-24"
                />
              </tr>
            </thead>
            <tbody>
              {visible.map((entry, index) => {
                const isSelected = selected?.id === entry.id
                const duration = nativeChatToolCallsInspectorDuration(entry, t)
                return (
                  <tr
                    key={entry.id}
                    data-selected={isSelected || undefined}
                    className={cn(
                      'border-t border-border/50 transition-colors first:border-t-0 motion-reduce:transition-none',
                      isSelected ? 'bg-accent' : 'hover:bg-accent/40'
                    )}
                  >
                    <td className="hidden py-1 pl-2 pr-1 tabular-nums text-muted-foreground @sm:table-cell">
                      {index + 1}
                    </td>
                    <td className="min-w-0 py-1 pl-1.5 pr-1 @sm:pl-1">
                      {/* A real button inside the row: keyboard users never need a mouse-only <tr>. */}
                      <button
                        type="button"
                        onClick={() => setSelectedId(isSelected ? null : entry.id)}
                        aria-expanded={isSelected}
                        className="flex w-full min-w-0 items-center gap-1.5 rounded-sm text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <NativeChatToolIcon
                          mcpIdentity={entry.mcpIdentity}
                          rowWord={entry.name}
                          input={undefined}
                          className="text-muted-foreground"
                        />
                        <span className="min-w-0 truncate font-mono text-xs text-foreground">
                          {entry.displayName}
                        </span>
                      </button>
                    </td>
                    <td
                      className={cn(
                        'py-1 px-1 text-xs',
                        NATIVE_CHAT_TOOL_CALLS_INSPECTOR_STATUS_CLASS[entry.status]
                      )}
                    >
                      {nativeChatToolCallsInspectorStatusLabel(entry.status, t)}
                    </td>
                    <td className="whitespace-nowrap py-1 pl-1 pr-2 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {duration ?? (
                        <span
                          aria-label={t(
                            'components.native-chat.tool.inspector.unrecordedDuration',
                            'No duration recorded'
                          )}
                        >
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                    {t('components.native-chat.tool.inspector.empty', 'No calls match.')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {selected ? (
          <div className="shrink-0 overflow-hidden rounded-lg border border-border/60 bg-card/40">
            <div className="flex items-center justify-end border-b border-border/60 bg-muted/40 px-1.5 py-0.5">
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label={t(
                  'components.native-chat.tool.inspector.closeDetail',
                  'Close call detail'
                )}
                className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
            <div className="p-2.5">
              <NativeChatToolCallDetail entry={selected} />
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
