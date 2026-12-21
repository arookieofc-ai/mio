import {
  endOfRollingWeekDayKey,
  formatLocalDateKey,
  isAgendaItemSnoozed,
  parseAgendaDateToLocalDay,
  startOfLocalDay
} from './agenda-dates'
import { compareAgendaTodoItems } from './agenda-grouping'
import type { AgendaDayGroup, AgendaItem, AgendaTimeRange } from './agenda-types'

function compareDayTimelineItems(a: AgendaItem, b: AgendaItem): number {
  const aIsEvent = a.source === 'calendar' ? 0 : 1
  const bIsEvent = b.source === 'calendar' ? 0 : 1
  if (aIsEvent !== bIsEvent) {
    return aIsEvent - bIsEvent
  }
  if (a.source === 'calendar' && b.source === 'calendar') {
    if (Boolean(a.allDay) !== Boolean(b.allDay)) {
      return a.allDay ? -1 : 1
    }
    return (Date.parse(a.startAt ?? '') || 0) - (Date.parse(b.startAt ?? '') || 0)
  }
  return compareAgendaTodoItems(a, b)
}

/** Builds a unified day-by-day timeline of calendar events, milestone-dated PRs/Issues, and dated local todos. */
export function buildAgendaTimelineDays(options: {
  items: readonly AgendaItem[]
  now: Date
  range: AgendaTimeRange
  snoozeUntilById: Readonly<Record<string, string>>
}): AgendaDayGroup[] {
  const { items, now, range, snoozeUntilById } = options
  const nowMs = now.getTime()
  const todayDate = startOfLocalDay(now)
  const todayKey = formatLocalDateKey(todayDate)
  const tomorrowKey = formatLocalDateKey(
    new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() + 1)
  )
  const weekEndKey = endOfRollingWeekDayKey(now)

  const overdueItems: AgendaItem[] = []
  const grouped = new Map<string, AgendaDayGroup>()

  for (const item of items) {
    if (item.completed) {
      continue
    }
    if (item.source !== 'calendar' && isAgendaItemSnoozed(item.id, snoozeUntilById, nowMs)) {
      continue
    }
    const parsed = parseAgendaDateToLocalDay(item.startAt ?? item.dueAt)
    if (!parsed) {
      continue
    }
    if (parsed.dayKey < todayKey) {
      if (item.source !== 'calendar') {
        overdueItems.push(item)
      }
      continue
    }
    if (range === 'today' && parsed.dayKey !== todayKey) {
      continue
    }
    if (range === 'week' && parsed.dayKey > weekEndKey) {
      continue
    }
    let group = grouped.get(parsed.dayKey)
    if (!group) {
      const parts = parsed.dayKey.split('-').map(Number)
      const dateMs = new Date(parts[0]!, parts[1]! - 1, parts[2]!, 0, 0, 0, 0).getTime()
      group = {
        dayKey: parsed.dayKey,
        isToday: parsed.dayKey === todayKey,
        isTomorrow: parsed.dayKey === tomorrowKey,
        dateMs,
        items: []
      }
      grouped.set(parsed.dayKey, group)
    }
    group.items.push(item)
  }

  const dayGroups = Array.from(grouped.values()).sort((a, b) => a.dateMs - b.dateMs)
  for (const group of dayGroups) {
    group.items.sort(compareDayTimelineItems)
  }
  if (overdueItems.length > 0) {
    overdueItems.sort(compareAgendaTodoItems)
    dayGroups.unshift({
      dayKey: 'overdue',
      isOverdue: true,
      isToday: false,
      isTomorrow: false,
      dateMs: todayDate.getTime() - 1,
      items: overdueItems
    })
  }
  return dayGroups
}
