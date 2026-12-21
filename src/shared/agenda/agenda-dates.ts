import type { AgendaSnoozePreset } from './agenda-types'

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
}

export function parseAgendaDateToLocalDay(value: string | null | undefined): {
  dayKey: string
  timestampMs: number
  isDateOnly: boolean
} | null {
  if (!value) {
    return null
  }
  const trimmed = value.trim()
  const dateOnly = DATE_ONLY_PATTERN.exec(trimmed)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    const localDate = new Date(year, month - 1, day, 0, 0, 0, 0)
    if (
      localDate.getFullYear() !== year ||
      localDate.getMonth() !== month - 1 ||
      localDate.getDate() !== day
    ) {
      return null
    }
    return {
      dayKey: formatLocalDateKey(localDate),
      timestampMs: localDate.getTime(),
      isDateOnly: true
    }
  }
  const parsedMs = Date.parse(trimmed)
  if (!Number.isFinite(parsedMs)) {
    return null
  }
  return {
    dayKey: formatLocalDateKey(new Date(parsedMs)),
    timestampMs: parsedMs,
    isDateOnly: false
  }
}

export function isAgendaItemSnoozed(
  itemId: string,
  snoozeUntilById: Readonly<Record<string, string>>,
  nowMs: number
): boolean {
  const until = snoozeUntilById[itemId]
  if (!until) {
    return false
  }
  const untilMs = Date.parse(until)
  return Number.isFinite(untilMs) && untilMs > nowMs
}

export function computeSnoozeUntilIso(preset: AgendaSnoozePreset, now: Date): string {
  if (preset === 'later_today') {
    return new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString()
  }
  if (preset === 'tomorrow') {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0)
    return tomorrow.toISOString()
  }
  // Next Monday at 09:00 local time.
  const dayOfWeek = now.getDay()
  const daysUntilMonday = dayOfWeek === 0 ? 1 : 8 - dayOfWeek
  const nextMonday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysUntilMonday,
    9,
    0,
    0,
    0
  )
  return nextMonday.toISOString()
}

export function pruneExpiredSnoozes(
  snoozeUntilById: Readonly<Record<string, string>>,
  nowMs: number
): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [id, until] of Object.entries(snoozeUntilById)) {
    const ms = Date.parse(until)
    if (Number.isFinite(ms) && ms > nowMs) {
      next[id] = until
    }
  }
  return next
}
