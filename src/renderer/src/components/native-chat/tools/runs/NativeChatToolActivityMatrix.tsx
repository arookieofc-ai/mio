import { useMemo } from 'react'
import { Activity, X } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type {
  NativeChatToolCallsInspectorEntry,
  NativeChatToolCallsInspectorKind,
  NativeChatToolCallsInspectorStatus
} from './native-chat-tool-calls-inspector-model'
import {
  NATIVE_CHAT_TOOL_ACTIVITY_KINDS,
  NATIVE_CHAT_TOOL_ACTIVITY_OUTCOMES,
  buildNativeChatToolActivityMatrix,
  type NativeChatToolActivityFilter
} from './native-chat-tool-activity-model'
import { nativeChatToolCallsInspectorStatusLabel as outcomeLabel } from './native-chat-tool-call-status-label'

const OUTCOME_COLOR_VAR: Record<NativeChatToolCallsInspectorStatus, string> = {
  completed: 'var(--chart-3)',
  running: 'var(--chart-1)',
  failed: 'var(--destructive)',
  interrupted: 'var(--chart-5)',
  unknown: 'var(--muted-foreground)'
}

const OUTCOME_DOT_CLASS: Record<NativeChatToolCallsInspectorStatus, string> = {
  completed: 'bg-chart-3',
  running: 'bg-chart-1',
  failed: 'bg-destructive',
  interrupted: 'bg-chart-5',
  unknown: 'bg-muted-foreground'
}

function kindLabel(kind: NativeChatToolCallsInspectorKind, t: Translate): string {
  switch (kind) {
    case 'mcp':
      return t('components.native-chat.tool.inspector.filters.mcp', 'MCP')
    case 'files':
      return t('components.native-chat.tool.inspector.filters.files', 'Files')
    case 'commands':
      return t('components.native-chat.tool.inspector.filters.commands', 'Commands')
    case 'other':
      return t('components.native-chat.tool.inspector.activity.otherKind', 'Other')
  }
}

export function NativeChatToolActivityMatrix({
  entries,
  filter,
  onFilterChange
}: {
  entries: readonly NativeChatToolCallsInspectorEntry[]
  filter: NativeChatToolActivityFilter | null
  onFilterChange: (filter: NativeChatToolActivityFilter | null) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const matrix = useMemo(() => buildNativeChatToolActivityMatrix(entries), [entries])
  const countByCell = useMemo(
    () => new Map(matrix.cells.map((cell) => [`${cell.kind}\0${cell.outcome}`, cell.count])),
    [matrix]
  )
  const shownOutcomes = useMemo(
    () => NATIVE_CHAT_TOOL_ACTIVITY_OUTCOMES.filter((outcome) => matrix.outcomeTotals[outcome] > 0),
    [matrix]
  )
  if (matrix.total === 0) {
    return null
  }

  const toggleKind = (kind: NativeChatToolCallsInspectorKind): void => {
    onFilterChange(
      filter?.kind === kind && filter.outcome === null ? null : { kind, outcome: null }
    )
  }
  const toggleOutcome = (outcome: NativeChatToolCallsInspectorStatus): void => {
    onFilterChange(
      filter?.kind === null && filter.outcome === outcome ? null : { kind: null, outcome }
    )
  }
  const toggleCell = (
    kind: NativeChatToolCallsInspectorKind,
    outcome: NativeChatToolCallsInspectorStatus
  ): void => {
    onFilterChange(filter?.kind === kind && filter.outcome === outcome ? null : { kind, outcome })
  }
  const filterKind = filter?.kind ?? null
  const filterOutcome = filter?.outcome ?? null
  const filterActive = filterKind !== null || filterOutcome !== null
  const filterLabel: string | null =
    filterKind !== null && filterOutcome !== null
      ? `${kindLabel(filterKind, t)} · ${outcomeLabel(filterOutcome, t)}`
      : filterKind !== null
        ? kindLabel(filterKind, t)
        : filterOutcome !== null
          ? outcomeLabel(filterOutcome, t)
          : null

  return (
    <section
      aria-label={t('components.native-chat.tool.inspector.activity.label', 'Call activity matrix')}
      className="min-w-0"
      data-native-chat-tool-activity-matrix
    >
      <div className="flex min-w-0 items-center gap-1.5 pb-1">
        <Activity aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate text-xs font-medium text-foreground">
          {t('components.native-chat.tool.inspector.activity.title', 'Call activity')}
        </span>
        <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">{matrix.total}</span>
        <div
          role="img"
          aria-label={t(
            'components.native-chat.tool.inspector.activity.bucket',
            '{{count}} calls in this part of the run',
            {
              count: matrix.total,
              defaultValue_one: '{{count}} call in this part of the run'
            }
          )}
          className="flex h-3 min-w-0 flex-1 items-end justify-end gap-px"
        >
          {matrix.buckets.map((bucket) => (
            <span
              key={bucket.index}
              title={t(
                'components.native-chat.tool.inspector.activity.bucket',
                '{{count}} calls in this part of the run',
                {
                  count: bucket.count,
                  defaultValue_one: '{{count}} call in this part of the run'
                }
              )}
              className="w-1.5 shrink-0 rounded-[1px] bg-chart-1"
              style={{
                height: `${Math.max(20, (bucket.count / matrix.maxBucket) * 100)}%`,
                opacity: 0.35 + (bucket.count / matrix.maxBucket) * 0.65
              }}
            />
          ))}
        </div>
        {filterActive ? (
          <>
            <span className="shrink-0 text-2xs text-muted-foreground">{filterLabel}</span>
            <button
              type="button"
              onClick={() => onFilterChange(null)}
              className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-md px-1 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <X aria-hidden className="size-3" />
              {t('components.native-chat.tool.inspector.activity.clear', 'Show all')}
            </button>
          </>
        ) : (
          <span className="shrink-0 text-2xs text-muted-foreground">
            {t('components.native-chat.tool.inspector.activity.hint', 'Select to filter')}
          </span>
        )}
      </div>

      <div>
        <div className="grid grid-cols-[4.5rem_repeat(4,minmax(0,1fr))] gap-0.5">
          <span aria-hidden />
          {NATIVE_CHAT_TOOL_ACTIVITY_KINDS.map((kind) => {
            const active = filterKind === kind && filterOutcome === null
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={active}
                data-activity-kind-filter={kind}
                onClick={() => toggleKind(kind)}
                className={cn(
                  'min-w-0 cursor-pointer truncate rounded-sm px-0.5 py-0.5 text-3xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                  active
                    ? 'bg-background text-foreground shadow-xs ring-2 ring-ring'
                    : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                )}
              >
                {kindLabel(kind, t)}
              </button>
            )
          })}
          {shownOutcomes.map((outcome) => {
            const outcomeActive = filterKind === null && filterOutcome === outcome
            return (
              <div key={outcome} className="contents">
                <button
                  type="button"
                  aria-pressed={outcomeActive}
                  data-activity-outcome-filter={outcome}
                  onClick={() => toggleOutcome(outcome)}
                  className={cn(
                    'flex min-h-4 min-w-0 cursor-pointer items-center gap-1 rounded-sm px-1 text-left text-3xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                    outcomeActive
                      ? 'bg-background font-medium text-foreground shadow-xs ring-2 ring-ring'
                      : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                  )}
                >
                  <span
                    aria-hidden
                    className={cn('size-1.5 shrink-0 rounded-full', OUTCOME_DOT_CLASS[outcome])}
                  />
                  <span className="truncate">{outcomeLabel(outcome, t)}</span>
                </button>
                {NATIVE_CHAT_TOOL_ACTIVITY_KINDS.map((kind) => {
                  const count = countByCell.get(`${kind}\0${outcome}`) ?? 0
                  const active = filterKind === kind && filterOutcome === outcome
                  const level =
                    count === 0
                      ? 0
                      : outcome === 'interrupted'
                        ? 8 + Math.round((count / matrix.maxCell) * 14)
                        : 10 + Math.round((count / matrix.maxCell) * 20)
                  return (
                    <button
                      key={`${outcome}:${kind}`}
                      type="button"
                      disabled={count === 0}
                      aria-pressed={active}
                      aria-label={`${kindLabel(kind, t)}, ${outcomeLabel(outcome, t)}: ${count}`}
                      data-activity-cell={`${kind}:${outcome}`}
                      onClick={() => toggleCell(kind, outcome)}
                      style={
                        count > 0
                          ? {
                              backgroundColor: `color-mix(in srgb, ${OUTCOME_COLOR_VAR[outcome]} ${level}%, var(--card))`
                            }
                          : undefined
                      }
                      className={cn(
                        'min-h-4 min-w-0 cursor-pointer rounded-sm text-center text-3xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                        count === 0
                          ? 'bg-muted/25 text-muted-foreground'
                          : 'text-foreground hover:brightness-105',
                        active && 'relative z-10 ring-2 ring-ring'
                      )}
                    >
                      {count === 0 ? '·' : count}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
