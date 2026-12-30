import React, { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { AgendaBucketedTodos } from '../../../../shared/agenda/agenda-grouping'
import type {
  AgendaItem,
  AgendaSnoozePreset,
  AgendaTimeRange
} from '../../../../shared/agenda/agenda-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { AgendaTodoRow } from './AgendaTodoRow'

type SectionKey = keyof AgendaBucketedTodos

function BucketSection({
  sectionKey,
  title,
  items,
  repos,
  defaultOpen,
  tone,
  onSnooze,
  onUnsnooze,
  onRemoteRemoved,
  onOpenLocalTodoDetails
}: {
  sectionKey: SectionKey
  title: string
  items: readonly AgendaItem[]
  repos: readonly Repo[]
  defaultOpen: boolean
  tone?: 'destructive' | 'default'
  onSnooze: (item: AgendaItem, preset: AgendaSnoozePreset) => void
  onUnsnooze: (item: AgendaItem) => void
  onRemoteRemoved: (itemId: string, source: 'github' | 'gitlab') => void
  onOpenLocalTodoDetails: (item: AgendaItem, trigger: HTMLButtonElement) => void
}): React.JSX.Element | null {
  const [open, setOpen] = useState(defaultOpen)
  if (items.length === 0) {
    return null
  }

  return (
    <section data-agenda-section={sectionKey} className="border-b border-border/50 last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-(--rail-page-gutter) py-2 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span
          className={cn(
            'text-2xs font-semibold uppercase tracking-wider',
            tone === 'destructive' ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          {title}
        </span>
        <span
          className={cn(
            'ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-3xs font-medium tabular-nums',
            tone === 'destructive'
              ? 'bg-destructive/15 text-destructive'
              : 'bg-muted text-muted-foreground'
          )}
        >
          {items.length}
        </span>
      </button>
      {open ? (
        <div>
          {items.map((item) => (
            <AgendaTodoRow
              key={item.id}
              item={item}
              repos={repos}
              isOverdue={sectionKey === 'overdue'}
              isSnoozed={sectionKey === 'snoozed'}
              onSnooze={onSnooze}
              onUnsnooze={onUnsnooze}
              onRemoteRemoved={onRemoteRemoved}
              onOpenLocalTodoDetails={onOpenLocalTodoDetails}
            />
          ))}
        </div>
      ) : null}
    </section>
  )
}

export function AgendaTodoSections({
  buckets,
  timeRange,
  repos,
  syncing,
  hasSearch,
  onSnooze,
  onUnsnooze,
  onRemoteRemoved,
  onOpenLocalTodoDetails
}: {
  buckets: AgendaBucketedTodos
  timeRange: AgendaTimeRange
  repos: readonly Repo[]
  syncing: boolean
  hasSearch: boolean
  onSnooze: (item: AgendaItem, preset: AgendaSnoozePreset) => void
  onUnsnooze: (item: AgendaItem) => void
  onRemoteRemoved: (itemId: string, source: 'github' | 'gitlab') => void
  onOpenLocalTodoDetails: (item: AgendaItem, trigger: HTMLButtonElement) => void
}): React.JSX.Element {
  const t = useTranslate()

  const showThisWeek = timeRange === 'week' || timeRange === 'all'
  const showLater = timeRange === 'all'
  const showNoDate = timeRange !== 'today'

  const totalVisible =
    buckets.overdue.length +
    buckets.today.length +
    (showThisWeek ? buckets.this_week.length : 0) +
    (showLater ? buckets.later.length : 0) +
    (showNoDate ? buckets.no_date.length : 0) +
    buckets.snoozed.length +
    buckets.completed.length

  if (totalVisible === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
        <p className="text-sm font-medium text-foreground">
          {syncing
            ? t('agenda.empty.syncing', 'Syncing todos across platforms…')
            : hasSearch
              ? t('agenda.empty.noMatches', 'No matching todos')
              : t('agenda.empty.allClear', 'All caught up')}
        </p>
        <p className="max-w-sm text-xs text-muted-foreground">
          {hasSearch
            ? t('agenda.empty.tryDifferentQuery', 'Try a different search or clear source filters.')
            : t(
                'agenda.empty.hint',
                'Add a local todo above, or connect GitHub and GitLab repositories to pull issues, PRs, reviews, and to-dos here.'
              )}
        </p>
      </div>
    )
  }

  return (
    <div className="pb-6">
      <BucketSection
        sectionKey="overdue"
        title={t('agenda.bucket.overdue', 'Overdue')}
        items={buckets.overdue}
        repos={repos}
        defaultOpen={true}
        tone="destructive"
        onSnooze={onSnooze}
        onUnsnooze={onUnsnooze}
        onRemoteRemoved={onRemoteRemoved}
        onOpenLocalTodoDetails={onOpenLocalTodoDetails}
      />
      <BucketSection
        sectionKey="today"
        title={t('agenda.bucket.today', 'Today')}
        items={buckets.today}
        repos={repos}
        defaultOpen={true}
        onSnooze={onSnooze}
        onUnsnooze={onUnsnooze}
        onRemoteRemoved={onRemoteRemoved}
        onOpenLocalTodoDetails={onOpenLocalTodoDetails}
      />
      {showThisWeek ? (
        <BucketSection
          sectionKey="this_week"
          title={t('agenda.bucket.thisWeek', 'This week')}
          items={buckets.this_week}
          repos={repos}
          defaultOpen={true}
          onSnooze={onSnooze}
          onUnsnooze={onUnsnooze}
          onRemoteRemoved={onRemoteRemoved}
          onOpenLocalTodoDetails={onOpenLocalTodoDetails}
        />
      ) : null}
      {showLater ? (
        <BucketSection
          sectionKey="later"
          title={t('agenda.bucket.later', 'Later')}
          items={buckets.later}
          repos={repos}
          defaultOpen={true}
          onSnooze={onSnooze}
          onUnsnooze={onUnsnooze}
          onRemoteRemoved={onRemoteRemoved}
          onOpenLocalTodoDetails={onOpenLocalTodoDetails}
        />
      ) : null}
      {showNoDate ? (
        <BucketSection
          key={`no-date-${timeRange}`}
          sectionKey="no_date"
          title={t('agenda.bucket.noDate', 'No date')}
          items={buckets.no_date}
          repos={repos}
          defaultOpen={timeRange === 'all'}
          onSnooze={onSnooze}
          onUnsnooze={onUnsnooze}
          onRemoteRemoved={onRemoteRemoved}
          onOpenLocalTodoDetails={onOpenLocalTodoDetails}
        />
      ) : null}
      <BucketSection
        sectionKey="snoozed"
        title={t('agenda.bucket.snoozed', 'Snoozed')}
        items={buckets.snoozed}
        repos={repos}
        defaultOpen={false}
        onSnooze={onSnooze}
        onUnsnooze={onUnsnooze}
        onRemoteRemoved={onRemoteRemoved}
        onOpenLocalTodoDetails={onOpenLocalTodoDetails}
      />
      <BucketSection
        sectionKey="completed"
        title={t('agenda.bucket.completed', 'Completed')}
        items={buckets.completed}
        repos={repos}
        defaultOpen={false}
        onSnooze={onSnooze}
        onUnsnooze={onUnsnooze}
        onRemoteRemoved={onRemoteRemoved}
        onOpenLocalTodoDetails={onOpenLocalTodoDetails}
      />
    </div>
  )
}
