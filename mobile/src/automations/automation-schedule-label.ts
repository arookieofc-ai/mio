import {
  describeAutomationSchedule,
  type AutomationScheduleDescriptor
} from '../../../src/shared/automations/scheduling/automation-schedules'
import { formatLocalizedAutomationSchedule } from '../../../src/shared/automations/scheduling/automation-schedule-copy'
import type { Translate } from '../i18n/mobile-i18n'

// Translate whole sentences; the shared English formatter also serves the CLI.
export function formatAutomationScheduleDescriptor(
  descriptor: AutomationScheduleDescriptor,
  t: Translate,
  locale: string
): string {
  return formatLocalizedAutomationSchedule(descriptor, t, {
    time: (hour, minute) =>
      new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(
        new Date(2024, 0, 1, hour, minute)
      ),
    weekday: (dayOfWeek) =>
      new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2024, 0, 7 + dayOfWeek))
      )
  })
}

export function formatAutomationSchedule(
  scheduleExpression: string,
  t: Translate,
  locale: string
): string {
  return formatAutomationScheduleDescriptor(
    describeAutomationSchedule(scheduleExpression),
    t,
    locale
  )
}

/** The schedule, with its time zone only when it isn't the phone's. */
export function automationScheduleText(
  automation: { rrule: string; timezone: string },
  t: Translate,
  locale: string
): string {
  const schedule = formatAutomationSchedule(automation.rrule, t, locale)
  return automation.timezone === Intl.DateTimeFormat().resolvedOptions().timeZone
    ? schedule
    : `${schedule} · ${automation.timezone}`
}
