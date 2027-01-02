import { useState, type RefObject } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  contextUsageRowGroup,
  formatContextTokenCount,
  keyContextUsageRows,
  type NativeChatContextUsageSummary
} from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import {
  CONTEXT_USAGE_RESERVED_FILL,
  contextUsageCategoryColorClass,
  contextUsageCategoryLabel,
  hasContextUsageCategoryColor
} from './context-usage-categories'
import { NativeChatContextMap } from './NativeChatContextMap'
import { nativeChatContextMapLayout } from './native-chat-context-map-model'

type ContextUsageView = 'list' | 'map'
type KeyedRow = ReturnType<typeof keyContextUsageRows>[number]
/** Below this share a gap would hide the segment itself. */
const SEGMENT_GAP_MIN_PERCENTAGE = 2

/** Deferred rows sit outside the window, so they show tokens and match no bar segment. */
function ContextUsageRowList({
  rows,
  swatch,
  muted = false
}: {
  rows: readonly KeyedRow[]
  swatch?: (row: KeyedRow['row']) => string
  muted?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <ul className={cn('space-y-1 text-xs', muted && 'text-muted-foreground')}>
      {rows.map(({ key, row }) => {
        const name = contextUsageCategoryLabel(row, t)
        return (
          <li key={key} className="flex items-center gap-2">
            {swatch ? (
              <span aria-hidden className={cn('size-2 shrink-0 rounded-xs', swatch(row))} />
            ) : null}
            <span className="min-w-0 flex-1 truncate" title={name}>
              {name}
            </span>
            <span className="shrink-0 tabular-nums">
              {row.deferred ? formatContextTokenCount(row.tokens) : `${row.percentage}%`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function ViewToggle({
  view,
  onChange
}: {
  view: ContextUsageView
  onChange: (view: ContextUsageView) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <SegmentedControl
      value={view}
      ariaLabel={t('components.native-chat.contextUsage.viewLabel', 'Context breakdown view')}
      selectionMode="toggleable"
      size="xs"
      onValueChange={onChange}
      options={(
        [
          { value: 'list', label: t('components.native-chat.contextUsage.listView', 'List') },
          { value: 'map', label: t('components.native-chat.contextUsage.mapView', 'Map') }
        ] satisfies { value: ContextUsageView; label: string }[]
      ).map((option) => ({
        ...option,
        dataAttributes: {
          'data-context-usage-view-option': option.value
        }
      }))}
    />
  )
}

/** The ring's popover body: one surface, a List | Map switch, and category-matched usage bars. */
export function NativeChatContextUsagePanel({
  usage,
  filled,
  critical = false,
  label,
  initialView = 'list',
  scrollerRef
}: {
  usage: NativeChatContextUsageSummary
  filled: number
  critical?: boolean
  label: string
  initialView?: ContextUsageView
  scrollerRef?: RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const [view, setView] = useState<ContextUsageView>(initialView)
  const usedLabel = formatContextTokenCount(usage.usedTokens)
  const windowLabel = formatContextTokenCount(usage.windowTokens)
  const rows = keyContextUsageRows(usage.rows)
  const inGroup = (group: ReturnType<typeof contextUsageRowGroup>): KeyedRow[] =>
    rows.filter(({ row }) => contextUsageRowGroup(row) === group)
  const used = inGroup('used')
  const reserved = inGroup('reserved')
  const open = [...reserved, ...inGroup('free')]
  const deferred = inGroup('deferred')
  const { windowTokens } = usage
  const share = (row: KeyedRow['row']): string => `${(row.tokens / (windowTokens || 1)) * 100}%`
  // Categories without a color of their own share one gray, so they sit together at the end.
  const segments = [
    ...used.filter(({ row }) => hasContextUsageCategoryColor(row.id)),
    ...used.filter(({ row }) => !hasContextUsageCategoryColor(row.id))
  ]
  const mapLayout = view === 'map' ? nativeChatContextMapLayout(usage) : null
  return (
    <>
      <div className="shrink-0 px-4 pt-4 last:pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-foreground">
              {t('components.native-chat.contextUsage.title', 'Context')}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5 text-xs tabular-nums">
              <span className="text-muted-foreground">{`${usedLabel} / ${windowLabel}`}</span>
              <span className={cn('font-semibold text-foreground', critical && 'text-destructive')}>
                {usage.percentage}%
              </span>
            </div>
          </div>
          <ViewToggle view={view} onChange={setView} />
        </div>
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={filled}
          aria-valuetext={`${usage.percentage}%`}
          className="mt-2.5 flex h-2.5 overflow-hidden rounded-xs bg-popover-foreground/10"
        >
          {windowTokens > 0 && used.length > 0 ? (
            segments.map(({ key, row }) => (
              <span
                key={key}
                className={cn(
                  'shrink-0',
                  contextUsageCategoryColorClass(row.id),
                  row.percentage > SEGMENT_GAP_MIN_PERCENTAGE &&
                    'border-r-2 border-transparent bg-clip-padding'
                )}
                style={{ width: share(row) }}
              />
            ))
          ) : (
            <span className="shrink-0 bg-primary" style={{ width: `${filled}%` }} />
          )}
          {windowTokens > 0 && reserved.length > 0 ? (
            <span
              className={cn('ml-auto shrink-0', CONTEXT_USAGE_RESERVED_FILL)}
              style={{
                width: `${(reserved.reduce((sum, { row }) => sum + row.tokens, 0) / windowTokens) * 100}%`
              }}
            />
          ) : null}
        </div>
      </div>
      <div
        ref={scrollerRef}
        data-native-chat-context-usage-view={view}
        className="scrollbar-sleek min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
      >
        {/* As wide as the card, so a scrollbar covers padding instead of shifting the values. */}
        <div className="w-[100cqi]">
          {view === 'map' && mapLayout ? (
            <div className="px-4 pt-3 pb-4">
              <NativeChatContextMap layout={mapLayout} usagePercentage={usage.percentage} />
              {usage.estimated ? (
                <p className="mt-3 text-2xs text-muted-foreground">
                  {t(
                    'components.native-chat.contextUsage.estimated',
                    'Estimated from the last response.'
                  )}
                </p>
              ) : null}
            </div>
          ) : (
            <>
              {used.length > 0 ? (
                <div className="px-4 pt-3 last:pb-4">
                  <ContextUsageRowList
                    rows={used}
                    swatch={(row) => contextUsageCategoryColorClass(row.id)}
                  />
                </div>
              ) : null}
              {open.length > 0 ? (
                <div className="px-4 pt-3 last:pb-4">
                  <ContextUsageRowList
                    rows={open}
                    muted
                    swatch={(row) =>
                      contextUsageRowGroup(row) === 'free'
                        ? 'bg-popover-foreground/15'
                        : CONTEXT_USAGE_RESERVED_FILL
                    }
                  />
                </div>
              ) : null}
              {rows.length === 0 && !usage.estimated ? (
                <p className="px-4 pt-3 pb-4 text-xs text-muted-foreground">
                  {t(
                    'components.native-chat.contextUsage.mapUnavailable',
                    'No breakdown is available yet.'
                  )}
                </p>
              ) : null}
              {deferred.length > 0 ? (
                <div className="mt-3 bg-popover-foreground/6 px-4 py-3 last:pb-4">
                  <p className="mb-1 text-2xs text-muted-foreground">
                    {t('components.native-chat.contextUsage.onDemand', 'On demand, not counted')}
                  </p>
                  <ContextUsageRowList rows={deferred} />
                </div>
              ) : null}
              {usage.estimated ? (
                <p className="px-4 pt-3 pb-4 text-2xs text-muted-foreground">
                  {t(
                    'components.native-chat.contextUsage.estimated',
                    'Estimated from the last response.'
                  )}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </>
  )
}
