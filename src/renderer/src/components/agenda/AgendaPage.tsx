import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Calendar, ExternalLink, Github, Gitlab, ListTodo } from 'lucide-react'
import { toast } from 'sonner'
import {
  RailPage,
  RailPageBody,
  RailPageNotice,
  RailPageScroll
} from '@/components/rail-page/RailPage'
import { RailPageHeader, RailPageRefreshButton } from '@/components/rail-page/RailPageHeader'
import { RailPageSearch } from '@/components/rail-page/RailPageSearch'
import { RailPageToolbar, RailPageViews } from '@/components/rail-page/RailPageToolbar'
import { Button } from '@/components/ui/button'
import { formatUiRelativeTimeFromDate } from '@/i18n/relative-time-format'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import {
  dedupeAgendaItems,
  partitionAgendaTodoItems
} from '../../../../shared/agenda/agenda-grouping'
import { buildAgendaTimelineDays } from '../../../../shared/agenda/agenda-timeline'
import type {
  AgendaItem,
  AgendaSnoozePreset,
  AgendaSource,
  AgendaTimeRange
} from '../../../../shared/agenda/agenda-types'
import { AgendaQuickAddBar } from './AgendaQuickAddBar'
import { AgendaLocalTodoDetailDialog } from './AgendaLocalTodoDetailDialog'
import { AgendaScheduleTimeline } from './AgendaScheduleTimeline'
import { AgendaTodoSections } from './AgendaTodoSections'
import { useAgendaLocalTodoDetails } from './useAgendaLocalTodoDetails'
import { localTodosToAgendaItems, useLocalTodos } from './storage/agenda-local-todo-store'
import {
  snoozeAgendaItem,
  unsnoozeAgendaItem,
  useAgendaSnoozedMap
} from './storage/agenda-snooze-store'
import { useAgendaSync } from './sync/use-agenda-sync'
type SourceTab = 'all' | 'github' | 'gitlab' | 'local'
type NarrowPane = 'todos' | 'schedule'

export default function AgendaPage(): React.JSX.Element {
  const t = useTranslate()
  const repos = useAppStore((s) => s.repos)
  const closeAgendaPage = useAppStore((s) => s.closeAgendaPage)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const preflightStatus = useAppStore((s) => s.preflightStatus)
  const preflightStatusChecked = useAppStore((s) => s.preflightStatusChecked)
  const refreshPreflightStatus = useAppStore((s) => s.refreshPreflightStatus)

  const glabInstalled = preflightStatusChecked && preflightStatus?.glab?.installed === true

  useEffect(() => {
    if (!preflightStatusChecked) {
      void refreshPreflightStatus()
    }
  }, [preflightStatusChecked, refreshPreflightStatus])

  const { snapshot, syncing, refreshAll, refreshSource, removeRemoteItem } = useAgendaSync({
    repos,
    glabInstalled
  })

  const localTodos = useLocalTodos()
  const snoozeUntilById = useAgendaSnoozedMap()

  const [sourceTab, setSourceTab] = useState<SourceTab>('all')
  const [timeRange, setTimeRange] = useState<AgendaTimeRange>('week')
  const [narrowPane, setNarrowPane] = useState<NarrowPane>('todos')
  const [searchQuery, setSearchQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const localTodoDetails = useAgendaLocalTodoDetails()
  const [nowDate] = useState(() => new Date())
  const allTodoItems = useMemo(() => {
    const localItems = localTodosToAgendaItems(localTodos)
    return dedupeAgendaItems([
      ...snapshot.itemsBySource.github,
      ...snapshot.itemsBySource.gitlab,
      ...localItems
    ])
  }, [localTodos, snapshot.itemsBySource.github, snapshot.itemsBySource.gitlab])

  const sourceFilter = useMemo<ReadonlySet<AgendaSource> | null>(
    () => (sourceTab === 'all' ? null : new Set<AgendaSource>([sourceTab])),
    [sourceTab]
  )

  const buckets = useMemo(
    () =>
      partitionAgendaTodoItems(allTodoItems, {
        now: nowDate,
        snoozeUntilById,
        sourceFilter,
        searchQuery
      }),
    [allTodoItems, nowDate, searchQuery, snoozeUntilById, sourceFilter]
  )

  const countsBySource = useMemo(() => {
    const counts = { all: 0, github: 0, gitlab: 0, local: 0 }
    for (const item of allTodoItems) {
      if (item.completed) {
        continue
      }
      counts.all += 1
      if (item.source === 'github' || item.source === 'gitlab' || item.source === 'local') {
        counts[item.source] += 1
      }
    }
    return counts
  }, [allTodoItems])

  const activeTodoCount =
    buckets.overdue.length +
    buckets.today.length +
    (timeRange !== 'today' ? buckets.this_week.length : 0) +
    (timeRange === 'all' ? buckets.later.length + buckets.no_date.length : 0)

  const timelineDayGroups = useMemo(() => {
    const filteredTodos =
      sourceFilter && sourceFilter.size > 0
        ? allTodoItems.filter((item) => sourceFilter.has(item.source))
        : allTodoItems
    const needle = searchQuery.trim().toLowerCase()
    const combined = [...snapshot.itemsBySource.calendar, ...filteredTodos]
    const searched = needle
      ? combined.filter((item) =>
          `${item.title} ${item.subtitle ?? ''} ${item.milestone?.title ?? ''}`
            .toLowerCase()
            .includes(needle)
        )
      : combined
    return buildAgendaTimelineDays({
      items: searched,
      now: nowDate,
      range: timeRange,
      snoozeUntilById
    })
  }, [
    allTodoItems,
    nowDate,
    searchQuery,
    snapshot.itemsBySource.calendar,
    snoozeUntilById,
    sourceFilter,
    timeRange
  ])

  const handleSnooze = useCallback(
    (item: AgendaItem, preset: AgendaSnoozePreset) => {
      snoozeAgendaItem(item.id, preset, new Date())
      toast.success(t('agenda.toast.snoozed', 'Todo snoozed'), {
        action: {
          label: t('agenda.action.undo', 'Undo'),
          onClick: () => unsnoozeAgendaItem(item.id)
        }
      })
    },
    [t]
  )

  const handleUnsnooze = useCallback(
    (item: AgendaItem) => {
      unsnoozeAgendaItem(item.id)
      toast.success(t('agenda.toast.unsnoozed', 'Restored to active list'))
    },
    [t]
  )

  const viewItems = useMemo(
    () => [
      {
        value: 'all' as const,
        label: t('agenda.filter.all', 'All'),
        count: countsBySource.all
      },
      {
        value: 'github' as const,
        label: (
          <span className="inline-flex items-center gap-1.5">
            <Github className="size-3.5" aria-hidden />
            <span>{t('agenda.source.github', 'GitHub')}</span>
          </span>
        ),
        count: countsBySource.github
      },
      {
        value: 'gitlab' as const,
        label: (
          <span className="inline-flex items-center gap-1.5">
            <Gitlab className="size-3.5" aria-hidden />
            <span>{t('agenda.source.gitlab', 'GitLab')}</span>
          </span>
        ),
        count: countsBySource.gitlab
      },
      {
        value: 'local' as const,
        label: (
          <span className="inline-flex items-center gap-1.5">
            <ListTodo className="size-3.5" aria-hidden />
            <span>{t('agenda.source.local', 'Local')}</span>
          </span>
        ),
        count: countsBySource.local
      }
    ],
    [countsBySource, t]
  )

  const syncErrors = useMemo(() => {
    const errors: { source: 'github' | 'gitlab'; message: string }[] = []
    if (snapshot.statusBySource.github.status === 'error' && snapshot.statusBySource.github.error) {
      errors.push({ source: 'github', message: snapshot.statusBySource.github.error })
    }
    if (snapshot.statusBySource.gitlab.status === 'error' && snapshot.statusBySource.gitlab.error) {
      errors.push({ source: 'gitlab', message: snapshot.statusBySource.gitlab.error })
    }
    return errors
  }, [snapshot.statusBySource.github, snapshot.statusBySource.gitlab])

  const lastSyncedLabel = snapshot.lastSyncedAt
    ? t('agenda.header.lastSynced', 'Synced {{time}}', {
        time: formatUiRelativeTimeFromDate(new Date(snapshot.lastSyncedAt).toISOString())
      })
    : undefined
  const fallbackFocusRef =
    narrowPane === 'schedule' ? localTodoDetails.scheduleFallbackRef : localTodoDetails.fallbackRef

  return (
    <RailPage data-agenda-page="">
      <RailPageHeader
        title={t('agenda.title', 'Today & Todos')}
        count={activeTodoCount}
        meta={lastSyncedLabel}
        close={{
          label: t('common.close', 'Close'),
          tooltip: t('agenda.closeTooltip', 'Close Today & Todos'),
          onClose: closeAgendaPage
        }}
        actions={
          <>
            <Button type="button" variant="outline" size="toolbar" onClick={() => openTaskPage()}>
              <ExternalLink className="size-3.5" />
              <span className="@max-[40rem]/rail-page:hidden">
                {t('agenda.header.openTasks', 'Tasks')}
              </span>
            </Button>
            <RailPageRefreshButton
              label={t('agenda.header.refresh', 'Sync all platforms')}
              busy={syncing}
              onRefresh={() => refreshAll({ force: true })}
            />
          </>
        }
      />

      <RailPageToolbar
        fadeOverflow
        start={
          <RailPageViews
            label={t('agenda.filter.label', 'Filter by platform')}
            items={viewItems}
            value={sourceTab}
            onValueChange={setSourceTab}
          />
        }
        end={
          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label={t('agenda.range.label', 'Time range')}
              className="flex items-center rounded-md border border-border p-0.5"
            >
              {(
                [
                  { id: 'today', label: t('agenda.range.today', 'Today') },
                  { id: 'week', label: t('agenda.range.week', 'This week') },
                  { id: 'all', label: t('agenda.range.all', 'All') }
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setTimeRange(option.id)}
                  aria-pressed={timeRange === option.id}
                  className={cn(
                    'rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                    timeRange === option.id
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="hidden items-center rounded-md border border-border p-0.5 @max-[56rem]/rail-page:flex">
              <button
                type="button"
                onClick={() => setNarrowPane('todos')}
                aria-pressed={narrowPane === 'todos'}
                className={cn(
                  'rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                  narrowPane === 'todos'
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t('agenda.pane.todos', 'Todos')}
              </button>
              <button
                type="button"
                onClick={() => setNarrowPane('schedule')}
                aria-pressed={narrowPane === 'schedule'}
                className={cn(
                  'inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium transition-colors',
                  narrowPane === 'schedule'
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Calendar className="size-3" />
                {t('agenda.pane.schedule', 'Schedule')}
              </button>
            </div>
            <RailPageSearch inputRef={searchInputRef} hasValue={searchQuery.length > 0}>
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t('agenda.search.placeholder', 'Filter todos…')}
                aria-label={t('agenda.search.placeholder', 'Filter todos…')}
                className="h-7 w-full bg-transparent pl-7 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </RailPageSearch>
          </div>
        }
      />

      {syncErrors.length > 0 ? (
        <RailPageNotice>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-destructive">
              <AlertCircle className="size-3.5 shrink-0" />
              <span className="truncate">
                {syncErrors.map((err) => `${err.source}: ${err.message}`).join(' · ')}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => refreshAll({ force: true })}
            >
              {t('common.retry', 'Retry')}
            </Button>
          </div>
        </RailPageNotice>
      ) : null}

      <RailPageBody className="flex-row overflow-hidden">
        <div
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col',
            narrowPane === 'schedule' && '@max-[56rem]/rail-page:hidden'
          )}
        >
          <AgendaQuickAddBar inputRef={localTodoDetails.fallbackRef} />
          <RailPageScroll className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
            <AgendaTodoSections
              buckets={buckets}
              timeRange={timeRange}
              repos={repos}
              syncing={syncing}
              hasSearch={searchQuery.trim().length > 0 || sourceTab !== 'all'}
              onSnooze={handleSnooze}
              onUnsnooze={handleUnsnooze}
              onRemoteRemoved={removeRemoteItem}
              onOpenLocalTodoDetails={localTodoDetails.open}
            />
          </RailPageScroll>
        </div>

        <div
          className={cn(
            'flex min-h-0 w-[336px] shrink-0 flex-col border-l border-border',
            '@max-[56rem]/rail-page:w-full @max-[56rem]/rail-page:border-l-0',
            narrowPane !== 'schedule' && '@max-[56rem]/rail-page:hidden'
          )}
        >
          <AgendaScheduleTimeline
            dayGroups={timelineDayGroups}
            timeRange={timeRange}
            repos={repos}
            status={snapshot.statusBySource.calendar}
            nowMs={nowDate.getTime()}
            onRefresh={() => refreshSource('calendar')}
            onOpenLocalTodoDetails={localTodoDetails.open}
            focusFallbackRef={localTodoDetails.scheduleFallbackRef}
          />
        </div>
      </RailPageBody>
      <AgendaLocalTodoDetailDialog
        item={localTodoDetails.item}
        repos={repos}
        onClose={localTodoDetails.close}
        returnFocusRef={localTodoDetails.triggerRef}
        fallbackFocusRef={fallbackFocusRef}
      />
    </RailPage>
  )
}
