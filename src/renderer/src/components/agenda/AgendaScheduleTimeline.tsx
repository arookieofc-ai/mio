import React from 'react'
import {
  AlertCircle,
  Calendar,
  Loader2,
  MapPin,
  RefreshCw,
  Settings,
  Users,
  Video
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import type {
  AgendaDayGroup,
  AgendaItem,
  AgendaSourceStatus
} from '../../../../shared/agenda/agenda-types'

function formatEventTimeRange(event: AgendaItem, allDayLabel: string): string {
  if (event.allDay) {
    return allDayLabel
  }
  const startMs = Date.parse(event.startAt ?? '')
  if (!Number.isFinite(startMs)) {
    return ''
  }
  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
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
  todayLabel: string,
  tomorrowLabel: string
): string {
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  }).format(new Date(group.dateMs))
  if (group.isToday) {
    return `${todayLabel} · ${dateLabel}`
  }
  if (group.isTomorrow) {
    return `${tomorrowLabel} · ${dateLabel}`
  }
  return dateLabel
}

export function AgendaScheduleTimeline({
  dayGroups,
  status,
  nowMs,
  onRefresh
}: {
  dayGroups: readonly AgendaDayGroup[]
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

  return (
    <aside data-agenda-schedule="" className="flex min-h-0 flex-1 flex-col bg-card/30">
      <div className="flex h-10.5 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Calendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <h2 className="truncate text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('agenda.schedule.title', 'Schedule')}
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
        {status.status === 'unconfigured' ? (
          <div className="rounded-lg border border-border bg-background p-4">
            <p className="text-[13px] font-medium text-foreground">
              {t('agenda.schedule.notConnectedTitle', 'Google Calendar not connected')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                'agenda.schedule.notConnectedBody',
                'Connect a Google account in Mio Settings to view today’s meetings and upcoming 7-day schedule here.'
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="mt-3 gap-1.5"
              onClick={handleConnectGoogle}
            >
              <Settings className="size-3.5" />
              {t('agenda.schedule.connectGoogle', 'Open Google Settings')}
            </Button>
          </div>
        ) : status.status === 'error' && dayGroups.length === 0 ? (
          <div className="rounded-lg border border-destructive/30 bg-background p-3.5 text-xs">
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
        ) : dayGroups.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-[13px] font-medium text-foreground">
              {status.status === 'syncing'
                ? t('agenda.schedule.syncing', 'Syncing schedule…')
                : t('agenda.schedule.empty', 'No upcoming events')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t('agenda.schedule.emptyHint', 'Your next 7 days are clear.')}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {dayGroups.map((group) => (
              <div key={group.dayKey} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'text-2xs font-semibold uppercase tracking-wider',
                      group.isToday ? 'text-foreground' : 'text-muted-foreground'
                    )}
                  >
                    {formatDayHeading(
                      group,
                      t('agenda.due.today', 'Today'),
                      t('agenda.due.tomorrow', 'Tomorrow')
                    )}
                  </span>
                  <span className="h-px flex-1 bg-border/60" />
                </div>

                <div className="flex flex-col gap-1.5">
                  {group.events.map((event) => {
                    const liveNow = isEventHappeningNow(event, nowMs)
                    const meta = event.meta.provider === 'calendar' ? event.meta : null
                    const declined = meta?.responseStatus === 'declined'
                    const timeRange = formatEventTimeRange(
                      event,
                      t('agenda.schedule.allDay', 'All day')
                    )

                    return (
                      <div
                        key={event.id}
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
                                <Badge variant="default" className="h-4 px-1.5 text-3xs">
                                  {t('agenda.schedule.now', 'Now')}
                                </Badge>
                              ) : null}
                            </div>
                            <p
                              className={cn(
                                'mt-0.5 text-[13px] font-medium leading-snug text-foreground',
                                declined && 'line-through'
                              )}
                            >
                              {event.title}
                            </p>
                          </div>
                          {meta?.meetUrl ? (
                            <Button
                              type="button"
                              variant={liveNow ? 'default' : 'outline'}
                              size="xs"
                              className="h-6 shrink-0 gap-1 px-2 text-2xs"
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
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
