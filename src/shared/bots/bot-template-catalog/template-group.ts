import type {
  BotTemplate,
  BotTemplateCategory,
  BotTemplateEvent,
  BotTemplateSchedule
} from '../bot-templates'

type TemplateDraft = Omit<
  BotTemplate,
  'id' | 'category' | 'schedules' | 'events' | 'connectors' | 'skills'
> & {
  connectors?: BotTemplate['connectors']
  skills?: BotTemplate['skills']
  schedules?: BotTemplateSchedule | BotTemplateSchedule[]
  events?: BotTemplateEvent | BotTemplateEvent[]
}

function templateList<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value]
}

/** Built-in groups own their category; a single schedule or event can be written without a list. */
export function defineBotTemplateGroup(
  category: BotTemplateCategory,
  drafts: Record<string, TemplateDraft>
): BotTemplate[] {
  return Object.entries(drafts).map(([id, draft]) => {
    const { connectors = [], schedules, events, skills = [], needsSetup, example, ...copy } = draft
    return {
      id,
      category,
      ...copy,
      connectors,
      schedules: templateList(schedules),
      events: templateList(events),
      skills,
      ...(Object.hasOwn(draft, 'needsSetup') ? { needsSetup } : {}),
      example
    }
  })
}
