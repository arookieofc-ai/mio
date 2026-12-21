import {
  computeSnoozeUntilIso,
  formatLocalDateKey,
  isAgendaItemSnoozed,
  parseAgendaDateToLocalDay,
  pruneExpiredSnoozes,
  startOfLocalDay
} from './agenda-dates'
import type {
  AgendaDayGroup,
  AgendaItem,
  AgendaItemKind,
  AgendaSource,
  AgendaTimeBucket
} from './agenda-types'

export {
  computeSnoozeUntilIso,
  formatLocalDateKey,
  isAgendaItemSnoozed,
  parseAgendaDateToLocalDay,
  pruneExpiredSnoozes,
  startOfLocalDay
}

const KIND_PRIORITY: Record<AgendaItemKind, number> = {
  review: 70,
  todo: 60,
  mr: 50,
  pr: 50,
  issue: 40,
  local_task: 35,
  notification: 30,
  event: 20
}

export function normalizeCanonicalUrl(url: string | null | undefined): string | null {
  if (!url) {
    return null
  }
  const trimmed = url.trim()
  if (!trimmed) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase()
    return `${parsed.host.toLowerCase()}${pathname}`
  } catch {
    return trimmed.toLowerCase()
  }
}

function mergeDuplicateAgendaItems(existing: AgendaItem, incoming: AgendaItem): AgendaItem {
  const keepIncomingPrimary = KIND_PRIORITY[incoming.kind] > KIND_PRIORITY[existing.kind]
  const primary = keepIncomingPrimary ? incoming : existing
  const secondary = keepIncomingPrimary ? existing : incoming

  let mergedMeta = primary.meta
  if (primary.meta.provider === 'github' && secondary.meta.provider === 'github') {
    mergedMeta = {
      ...primary.meta,
      workItem: primary.meta.workItem ?? secondary.meta.workItem,
      notification: primary.meta.notification ?? secondary.meta.notification,
      repoId: primary.meta.repoId ?? secondary.meta.repoId,
      unread: Boolean(primary.meta.unread || secondary.meta.unread),
      reason: primary.meta.reason ?? secondary.meta.reason
    }
  } else if (primary.meta.provider === 'gitlab' && secondary.meta.provider === 'gitlab') {
    mergedMeta = {
      ...primary.meta,
      workItem: primary.meta.workItem ?? secondary.meta.workItem,
      todo: primary.meta.todo ?? secondary.meta.todo,
      todoRepoId: primary.meta.todoRepoId ?? secondary.meta.todoRepoId,
      repoId: primary.meta.repoId ?? secondary.meta.repoId,
      actionName: primary.meta.actionName ?? secondary.meta.actionName
    }
  }

  return {
    ...primary,
    urgent: Boolean(primary.urgent || secondary.urgent),
    updatedAt:
      Date.parse(incoming.updatedAt) > Date.parse(existing.updatedAt)
        ? incoming.updatedAt
        : existing.updatedAt,
    meta: mergedMeta
  }
}

/** Collapses duplicate items pointing to the same remote URL while preserving the richest payload. */
export function dedupeAgendaItems(items: readonly AgendaItem[]): AgendaItem[] {
  const byKey = new Map<string, AgendaItem>()
  const order: string[] = []

  for (const item of items) {
    const canonicalUrl = normalizeCanonicalUrl(item.dedupeKey ?? item.url)
    const key =
      item.source === 'calendar' || item.source === 'local'
        ? item.id
        : canonicalUrl
          ? `${item.source}:${canonicalUrl}`
          : item.id

    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, item)
      order.push(key)
    } else {
      byKey.set(key, mergeDuplicateAgendaItems(existing, item))
    }
  }

  return order.map((key) => byKey.get(key)!).filter(Boolean)
}

export function classifyAgendaBucket(item: AgendaItem, now: Date): AgendaTimeBucket {
  const todayKey = formatLocalDateKey(now)
  const parsedDue = parseAgendaDateToLocalDay(item.dueAt ?? item.startAt)

  if (parsedDue) {
    if (parsedDue.dayKey < todayKey) {
      return 'overdue'
    }
    if (parsedDue.dayKey === todayKey) {
      return 'today'
    }
    return 'upcoming'
  }

  // Actionable requests explicitly waiting on the user surface in Today's Focus.
  if (
    item.kind === 'review' ||
    item.kind === 'todo' ||
    (item.kind === 'notification' && item.meta.provider === 'github' && item.meta.unread)
  ) {
    return 'today'
  }

  return 'no_date'
}

export function compareAgendaTodoItems(a: AgendaItem, b: AgendaItem): number {
  const aUrgent = a.urgent ? 1 : 0
  const bUrgent = b.urgent ? 1 : 0
  if (aUrgent !== bUrgent) {
    return bUrgent - aUrgent
  }
  const aDue = parseAgendaDateToLocalDay(a.dueAt)?.timestampMs ?? Number.POSITIVE_INFINITY
  const bDue = parseAgendaDateToLocalDay(b.dueAt)?.timestampMs ?? Number.POSITIVE_INFINITY
  if (aDue !== bDue) {
    return aDue - bDue
  }
  const aPriority = KIND_PRIORITY[a.kind]
  const bPriority = KIND_PRIORITY[b.kind]
  if (aPriority !== bPriority) {
    return bPriority - aPriority
  }
  const aUpdated = Date.parse(a.updatedAt) || 0
  const bUpdated = Date.parse(b.updatedAt) || 0
  return bUpdated - aUpdated
}

export type AgendaBucketedTodos = {
  overdue: AgendaItem[]
  today: AgendaItem[]
  upcoming: AgendaItem[]
  no_date: AgendaItem[]
  snoozed: AgendaItem[]
  completed: AgendaItem[]
}

export function partitionAgendaTodoItems(
  items: readonly AgendaItem[],
  options: {
    now: Date
    snoozeUntilById: Readonly<Record<string, string>>
    sourceFilter: ReadonlySet<AgendaSource> | null
    searchQuery: string
  }
): AgendaBucketedTodos {
  const { now, snoozeUntilById, sourceFilter, searchQuery } = options
  const nowMs = now.getTime()
  const needle = searchQuery.trim().toLowerCase()

  const buckets: AgendaBucketedTodos = {
    overdue: [],
    today: [],
    upcoming: [],
    no_date: [],
    snoozed: [],
    completed: []
  }

  for (const item of items) {
    if (item.source === 'calendar') {
      continue
    }
    if (sourceFilter && sourceFilter.size > 0 && !sourceFilter.has(item.source)) {
      continue
    }
    if (needle) {
      const hay = `${item.title} ${item.subtitle ?? ''}`.toLowerCase()
      if (!hay.includes(needle)) {
        continue
      }
    }
    if (item.completed) {
      buckets.completed.push(item)
      continue
    }
    if (isAgendaItemSnoozed(item.id, snoozeUntilById, nowMs)) {
      buckets.snoozed.push(item)
      continue
    }
    const bucket = classifyAgendaBucket(item, now)
    buckets[bucket].push(item)
  }

  buckets.overdue.sort(compareAgendaTodoItems)
  buckets.today.sort(compareAgendaTodoItems)
  buckets.upcoming.sort(compareAgendaTodoItems)
  buckets.no_date.sort(compareAgendaTodoItems)
  buckets.snoozed.sort(compareAgendaTodoItems)
  buckets.completed.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))

  return buckets
}

export function groupCalendarEventsByDay(
  events: readonly AgendaItem[],
  now: Date
): AgendaDayGroup[] {
  const todayDate = startOfLocalDay(now)
  const todayKey = formatLocalDateKey(todayDate)
  const tomorrowKey = formatLocalDateKey(
    new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() + 1)
  )

  const grouped = new Map<string, AgendaDayGroup>()
  for (const event of events) {
    const parsed = parseAgendaDateToLocalDay(event.startAt ?? event.dueAt)
    if (!parsed) {
      continue
    }
    let group = grouped.get(parsed.dayKey)
    if (!group) {
      const dayParts = parsed.dayKey.split('-').map(Number)
      const dateMs = new Date(dayParts[0]!, dayParts[1]! - 1, dayParts[2]!, 0, 0, 0, 0).getTime()
      group = {
        dayKey: parsed.dayKey,
        isToday: parsed.dayKey === todayKey,
        isTomorrow: parsed.dayKey === tomorrowKey,
        dateMs,
        events: []
      }
      grouped.set(parsed.dayKey, group)
    }
    group.events.push(event)
  }

  const result = Array.from(grouped.values()).sort((a, b) => a.dateMs - b.dateMs)
  for (const group of result) {
    group.events.sort((a, b) => {
      if (Boolean(a.allDay) !== Boolean(b.allDay)) {
        return a.allDay ? -1 : 1
      }
      const aMs = Date.parse(a.startAt ?? a.dueAt ?? '') || 0
      const bMs = Date.parse(b.startAt ?? b.dueAt ?? '') || 0
      return aMs - bMs
    })
  }
  return result
}
