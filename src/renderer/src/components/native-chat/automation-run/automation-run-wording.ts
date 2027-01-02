// How the desktop words an automation run's row: each phrase by its own key, times as the chat's
// wait cards write them, and the automation's schedule.
import { useMemo } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { formatWaitTime } from '@/components/bots/bot-wait-copy'
import { formatUiAutomationScheduleDescriptor } from '@/lib/automations/automation-schedule-label'
import { botAutomationWhenParts } from '../../../../../shared/bots/bot-automation-when'
import type { BotAutomationFacts } from '../../../../../shared/bots/bot-automation-rows'
import {
  AUTOMATION_RUN_COPY,
  type AutomationRunWording,
  type SayAutomationRun
} from '../../../../../shared/automations/automation-run-row-words'

/** Says a run row's phrase in the desktop's language. */
export function sayAutomationRun(t: Translate): SayAutomationRun {
  return (key, params) =>
    t(`components.native-chat.automationRun.${key}`, AUTOMATION_RUN_COPY[key], params)
}

/** An automation's row wording: a run's as saved when it ran, or the automation's own. */
export function useAutomationRunWording(
  automation: Pick<BotAutomationFacts, 'dtstart' | 'rrule' | 'on'>
): AutomationRunWording {
  const t = useTranslate()
  return useMemo(() => {
    const schedule = botAutomationWhenParts(automation).find((part) => part.kind === 'schedule')
    return {
      say: sayAutomationRun(t),
      formatTime: (at) => formatWaitTime(at),
      schedule:
        schedule?.kind === 'schedule'
          ? formatUiAutomationScheduleDescriptor(schedule.schedule, t)
          : ''
    }
  }, [automation, t])
}
