// Which of a source's events this bot's Mio Cloud sends: GitHub's newer events, and finished workflow
// runs, only where it lists them.
import {
  CI_FINISHED_EVENT_KINDS,
  GITHUB2_EVENT_KINDS,
  WORKFLOW_EVENT_KINDS
} from '../../shared/automation-github-triggers'
import {
  AUTOMATION_EVENT_KINDS,
  type AutomationEventSource
} from '../../shared/automation-event-triggers'
import type { BotConnectors } from '../../shared/bot-event-sources'
import { GOOGLE_EVENT_SOURCES } from '../../shared/automation-google-triggers'
import { RuntimeClientError } from '../runtime/connection/types'

const ALL_SOURCES: readonly AutomationEventSource[] = [
  'slack',
  'github',
  'linear',
  ...GOOGLE_EVENT_SOURCES,
  'webhook'
]

export function parseAutomationEventSource(
  raw: string | undefined
): AutomationEventSource | undefined {
  if (raw === undefined) {
    return undefined
  }
  const source = ALL_SOURCES.find((candidate) => candidate === raw)
  if (!source) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--source must be one of ${ALL_SOURCES.join(', ')}`
    )
  }
  return source
}

export function offeredEventSources(
  only?: AutomationEventSource,
  bot?: BotConnectors
): readonly AutomationEventSource[] {
  const offered = ALL_SOURCES.filter((source) => source !== 'webhook' || bot?.webhooks === true)
  return only ? offered.filter((source) => source === only) : offered
}

/** A source's events this bot's Mio Cloud sends: GitHub's newer ones only where it lists them. */
export function offeredEvents(
  source: AutomationEventSource,
  bot?: BotConnectors
): readonly string[] {
  const kinds: readonly string[] = AUTOMATION_EVENT_KINDS[source]
  if (source !== 'github' || !bot) {
    return kinds
  }
  return kinds.filter(
    (event) =>
      (bot.githubEvents2 === true || !GITHUB2_EVENT_KINDS.includes(event)) &&
      (bot.githubWorkflows === true || !WORKFLOW_EVENT_KINDS.includes(event)) &&
      (bot.githubCiFinished === true || !CI_FINISHED_EVENT_KINDS.includes(event))
  )
}
