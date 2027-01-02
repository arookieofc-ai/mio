import {
  formatAutomationScheduleTime,
  type AutomationScheduleDescriptor
} from '../../../../shared/automations/scheduling/automation-schedules'
import { formatLocalizedAutomationSchedule } from '../../../../shared/automations/scheduling/automation-schedule-copy'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getUiWeekdayNames } from '@/i18n/weekday-names'

/** Translate whole schedule sentences for locale grammar; the shared English formatter also serves the CLI. */
export function formatUiAutomationScheduleDescriptor(
  descriptor: AutomationScheduleDescriptor,
  t: Translate = translate,
  intlLocale?: string
): string {
  return formatLocalizedAutomationSchedule(descriptor, t, {
    time: formatAutomationScheduleTime,
    weekday: (dayOfWeek) => getUiWeekdayNames(intlLocale)[dayOfWeek]
  })
}
