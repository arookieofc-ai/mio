import React from 'react'
import {
  AlertCircle,
  Calendar,
  Github,
  Gitlab,
  ListTodo,
  Loader2,
  MapPin,
  Milestone,
  RefreshCw,
  Settings,
  Users,
  Video
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import type {
  AgendaDayGroup,
  AgendaItem,
  AgendaSourceStatus,
  AgendaTimeRange
} from '../../../../shared/agenda/agenda-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import {
  openAgendaItemInBrowser,
  openAgendaItemInTasks,
  openAgendaItemInWorkspace
} from './agenda-item-actions'

const EVENT_TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
const DAY_HEADING_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  month: 'short',
  day: 'numeric'
}

function formatEventTimeRange(event: AgendaItem, allDayLabel: string): string {
  if (event.allDay) {
    return allDayLabel
  }
  const startMs = Date.parse(event.startAt ?? '')
  if (!Number.isFinite(startMs)) {
    return ''
  }
  const timeFmt = uiDateTimeFormat(EVENT_TIME_FORMAT)
  const startStr = timeFmt.format(new Date(startMs))
  const endMs = Date.parse(event.endAt ?? '')
  if (!Number.isFinite(endMs)) {
    return startStr
  }
  return `${startStr} – ${timeFmt.format(new Date(endMs))}`
}

function isEventHappeningNow(event: AgendaItem, nowMs: number): boolean {
  if (event.allDay) {
    return false
  }
  const startMs = Date.parse(event.startAt ?? '')
  const endMs = Date.parse(event.endAt ?? '')
  return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= nowMs && nowMs <= endMs
}

function formatDayHeading(
  group: AgendaDayGroup,
  labels: { overdue: string; today: string; tomorrow: string }
): string {
  if (group.isOverdue) {
    return labels.overdue
  }
  const dateLabel = uiDateTimeFormat(DAY_HEADING_FORMAT).format(new Date(group.dateMs))
  if (group.isToday) {
    return `${labels.today} · ${dateLabel}`
  }
  if (group.isTomorrow) {
    return `${labels.tomorrow} · ${dateLabel}`
  }
  return dateLabel
}

function TimelineSourceIcon({ source }: { source: AgendaItem['source'] }): React.JSX.Element {
  if (source === 'github') {
    return <Github className="size-3 shrink-0 text-muted-foreground" aria-hidden />
  }
  if (source === 'gitlab') {
    return <Gitlab className="size-3 shrink-0 text-muted-foreground" aria-hidden />
  }
  return <ListTodo className="size-3 shrink-0 text-muted-foreground" aria-hidden />
}

function TimelineItemCard({
  item,
  repos,
  nowMs,
  isOverdue
}: {
  item: AgendaItem
  repos: readonly Repo[]
  nowMs: number
  isOverdue: boolean
}): React.JSX.Element {
  const t = useTranslate()

  if (item.source === 'calendar') {
    const liveNow = isEventHappeningNow(item, nowMs)
    const meta = item.meta.provider === 'calendar' ? item.meta : null
    const declined = meta?.responseStatus === 'declined'
    const timeRange = formatEventTimeRange(item, t('agenda.schedule.allDay', 'All day'))

    return (
      <div
        className={cn(
          'rounded-md border px-3 py-2 transition-colors',
          liveNow
            ? 'border-ring bg-accent/60'
            : 'border-border/80 bg-background hover:bg-accent/40',
          declined && 'opacity-55'
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-2xs font-medium tabular-nums text-muted-foreground">
                {timeRange}
              </span>
              {liveNow ? (
                <Badge variant="paneLabel">{t('agenda.schedule.now', 'Now')}</Badge>
              ) : null}
            </div>
            <p
              className={cn(
                'mt-0.5 text-[13px] font-medium leading-snug text-foreground',
                declined && 'line-through'
              )}
            >
              {item.title}
            </p>
          </div>
          {meta?.meetUrl ? (
            <Button
              type="button"
              variant={liveNow ? 'default' : 'outline'}
              size="xs-compact"
              onClick={(e) => openAppHttpLink(meta.meetUrl!, { event: e })}
            >
              <Video className="size-3" />
              {t('agenda.schedule.join', 'Join')}
            </Button>
          ) : null}
        </div>

        {meta && (meta.location || meta.attendeesCount > 1) ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
            {meta.location ? (
              <span className="inline-flex min-w-0 items-center gap-1 truncate">
                <MapPin className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{meta.location}</span>
              </span>
            ) : null}
            {meta.attendeesCount > 1 ? (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Users className="size-3 shrink-0" aria-hidden />
                {meta.attendeesCount}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  const hasTasksDetail =
    (item.meta.provider === 'github' && Boolean(item.meta.workItem)) ||
    (item.meta.provider === 'gitlab' && Boolean(item.meta.workItem))

  return (
    <button
      type="button"
      onClick={(event) => {
        if (hasTasksDetail) {
          openAgendaItemInTasks(item, repos)
        } else if (item.url) {
          openAgendaItemInBrowser(item, event)
        } else {
          openAgendaItemInWorkspace(item, repos)
        }
      }}
      className={cn(
        'w-full rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isOverdue ? 'border-destructive/35 bg-background' : 'border-border/80 bg-background'
      )}
    >
      <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        <TimelineSourceIcon source={item.source} />
        <span className="min-w-0 truncate">
          {item.subtitle ?? t('agenda.source.local', 'Local')}
        </span>
        {isOverdue && item.dueAt ? (
          <span className="ml-auto shrink-0 font-medium tabular-nums text-destructive">
            {item.dueAt}
          </span>
        ) : null}
      </div>
      <p className="mt-0.5 line-clamp-2 text-[13px] font-medium leading-snug text-foreground">
        {item.title}
      </p>
      {item.milestone?.title ? (
        <div className="mt-1.5 flex items-center gap-1 text-2xs text-muted-foreground">
          <Milestone className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{item.milestone.title}</span>
        </div>
      ) : null}
    </button>
  )
}

export function AgendaScheduleTimeline({
  dayGroups,
  timeRange,
  repos,
  status,
  nowMs,
  onRefresh
}: {
  dayGroups: readonly AgendaDayGroup[]
  timeRange: AgendaTimeRange
  repos: readonly Repo[]
  status: AgendaSourceStatus
  nowMs: number
  onRefresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)

  const handleConnectGoogle = (): void => {
    openSettingsTarget({ pane: 'bots', repoId: null })
    openSettingsPage()
  }

  const rangeHint =
    timeRange === 'today'
      ? t('agenda.schedule.emptyTodayHint', 'No meetings or milestone deadlines scheduled today.')
      : timeRange === 'week'
        ? t(
            'agenda.schedule.emptyWeekHint',
            'No meetings or milestone deadlines scheduled for today and this week.'
          )
        : t('agenda.schedule.emptyHint', 'No dated events, milestones, or todos found.')

  return (
    <aside data-agenda-schedule="" className="flex min-h-0 flex-1 flex-col bg-card/30">
      <div className="flex h-10.5 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Calendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <h2 className="truncate text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('agenda.schedule.title', 'Timeline')}
          </h2>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={status.status === 'syncing'}
              onClick={onRefresh}
              aria-label={t('agenda.schedule.refresh', 'Refresh calendar')}
            >
              {status.status === 'syncing' ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {t('agenda.schedule.refresh', 'Refresh calendar')}
          </TooltipContent>
        </Tooltip>
      </div>

      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {status.status === 'error' && dayGroups.length === 0 ? (
          <div className="mb-3 rounded-lg border border-destructive/30 bg-background p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-medium text-destructive">
              <AlertCircle className="size-3.5 shrink-0" />
              <span>{t('agenda.schedule.errorTitle', 'Could not sync Google Calendar')}</span>
            </div>
            {status.error ? (
              <p className="mt-1 break-words text-muted-foreground">{status.error}</p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="mt-2.5"
              onClick={onRefresh}
            >
              {t('common.retry', 'Retry')}
            </Button>
          </div>
        ) : null}

        {dayGroups.length > 0 ? (
          <div className="relative flex flex-col gap-4 pl-4 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
            {dayGroups.map((group) => (
              <div key={group.dayKey} className="relative flex flex-col gap-1.5">
                <span
                  aria-hidden
                  className={cn(
                    'absolute -left-4 top-1 size-2.5 rounded-full border-2 border-background',
                    group.isOverdue
                      ? 'bg-destructive'
                      : group.isToday
                        ? 'bg-foreground'
                        : 'bg-muted-foreground/50'
                  )}
                />
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'text-2xs font-semibold uppercase tracking-wider',
                      group.isOverdue
                        ? 'text-destructive'
                        : group.isToday
                          ? 'text-foreground'
                          : 'text-muted-foreground'
                    )}
                  >
                    {formatDayHeading(group, {
                      overdue: t('agenda.bucket.overdue', 'Overdue'),
                      today: t('agenda.due.today', 'Today'),
                      tomorrow: t('agenda.due.tomorrow', 'Tomorrow')
                    })}
                  </span>
                  <span className="h-px flex-1 bg-border/60" />
                </div>

                <div className="flex flex-col gap-1.5">
                  {group.items.map((item) => (
                    <TimelineItemCard
                      key={item.id}
                      item={item}
                      repos={repos}
                      nowMs={nowMs}
                      isOverdue={Boolean(group.isOverdue)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : status.status !== 'unconfigured' ? (
          <div className="py-8 text-center">
            <p className="text-[13px] font-medium text-foreground">
              {status.status === 'syncing'
                ? t('agenda.schedule.syncing', 'Syncing schedule…')
                : t('agenda.schedule.empty', 'Nothing scheduled')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{rangeHint}</p>
          </div>
        ) : null}

        {status.status === 'unconfigured' ? (
          <div
            className={cn(
              'rounded-lg border border-border bg-background p-3.5',
              dayGroups.length > 0 && 'mt-4'
            )}
          >
            <p className="text-[13px] font-medium text-foreground">
              {t('agenda.schedule.notConnectedTitle', 'Google Calendar not connected')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                'agenda.schedule.notConnectedBody',
                'Connect a Google account in Mio Settings to also include your meetings alongside milestone deadlines.'
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="mt-3"
              onClick={handleConnectGoogle}
            >
              <Settings className="size-3.5" />
              {t('agenda.schedule.connectGoogle', 'Open Google Settings')}
            </Button>
          </div>
        ) : null}
      </div>
    </aside>
  )
}
