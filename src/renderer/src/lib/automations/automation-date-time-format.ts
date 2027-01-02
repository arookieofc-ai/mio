import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'

const AUTOMATION_DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
}

export function formatAutomationDateTime(
  value: number | null | undefined,
  t: Translate = translate,
  intlLocale?: string
): string {
  if (!value) {
    return t('auto.components.automations.automationPageParts.never', 'Never')
  }
  return uiDateTimeFormat(AUTOMATION_DATE_TIME_OPTIONS, intlLocale).format(value)
}
