import { translate } from '@/i18n/i18n'
import type { AutomationBotTarget } from '../../../../shared/automations/automation-definition'
import {
  isConnectorTrigger,
  isWebhookTrigger,
  type AutomationEventTrigger
} from '../../../../shared/automation-event-triggers'
import { isGoogleTrigger } from '../../../../shared/automation-google-triggers'
import { eventLabel } from '@/components/bots/bot-automation-when'
import {
  googleTriggerPhrases,
  peoplePhrase,
  placesPhrase,
  subjectPhrase
} from '@/components/bots/bot-automation-event-places'

/** "On a Slack message · in a thread in #mio · from Nora · containing “deploy”": one event, by name. */
export function eventTriggerLine(trigger: AutomationEventTrigger): string {
  const rule = isConnectorTrigger(trigger) ? trigger : null
  const webhook = isWebhookTrigger(trigger) ? trigger : null
  const contains = rule?.textContains ?? webhook?.textContains
  return [
    eventLabel(trigger),
    ...(rule
      ? [placesPhrase(rule), subjectPhrase(rule), peoplePhrase(rule)].flatMap((part) => part ?? [])
      : webhook?.subject
        ? [
            translate('automations.botEvents.subject', 'on {{subject}}', {
              subject: webhook.subject
            })
          ]
        : []),
    ...(isGoogleTrigger(trigger) ? googleTriggerPhrases(trigger) : []),
    ...(rule?.onOwnerMessage
      ? [translate('automations.botEvents.onOwnerMessage', 'on your messages')]
      : []),
    ...(contains
      ? [
          translate('automations.botEvents.contains', 'containing “{{text}}”', {
            text: contains
          })
        ]
      : [])
  ].join(' · ')
}

/** The chat a bot automation runs in when it names one, by the title saved with it. */
export function botTargetChatTitle(chat: NonNullable<AutomationBotTarget['chat']>): string {
  return chat.title || translate('automations.botTarget.runsInUntitledChat', 'An untitled chat')
}
