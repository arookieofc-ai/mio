import { isPlainObject } from './hooks-json-read'
import {
  buildManagedCommandHook,
  type HookDefinition,
  type HooksConfig
} from './hook-config-schema'
import {
  createManagedCommandMatcher,
  removeManagedCommands,
  stripManagedHookEntries
} from '../commands/managed-hook-command-matching'

type ManagedHookJsonEvent =
  | string
  | {
      readonly eventName: string
      readonly definition: Readonly<Record<string, unknown>>
    }

export function buildInstalledManagedHookEvents(
  config: HooksConfig,
  events: readonly ManagedHookJsonEvent[],
  command: string | ((eventName: string) => string),
  scriptFileName: string,
  buildDefinition?: (command: string, eventName: string) => HookDefinition
): Record<string, HookDefinition[]> {
  const nextHooks = { ...config.hooks }
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  const managedEvents = new Set<string>(
    events.map((event) => (typeof event === 'string' ? event : event.eventName))
  )

  stripManagedHookEntries(nextHooks, isManagedCommand, managedEvents)

  for (const event of events) {
    const eventName = typeof event === 'string' ? event : event.eventName
    const eventCommand = typeof command === 'function' ? command(eventName) : command
    const current = Array.isArray(nextHooks[eventName]) ? nextHooks[eventName] : []
    const cleaned = removeManagedCommands(current, isManagedCommand)
    const definition = buildDefinition?.(eventCommand, eventName) ?? {
      ...(typeof event === 'string' ? {} : event.definition),
      hooks: [buildManagedCommandHook(eventCommand)]
    }
    nextHooks[eventName] = [...cleaned, definition]
  }

  return nextHooks
}

/** Treat malformed user-edited nodes as absent events when reporting installation status. */
export function readManagedHookEventsFromJson(
  parsed: unknown,
  events: readonly string[],
  isManagedCommand: (command: string | undefined) => boolean
): Set<string> {
  const hooks = isPlainObject(parsed) && isPlainObject(parsed.hooks) ? parsed.hooks : {}
  return new Set(
    events.filter((event) =>
      asArray(hooks[event]).some((definition) =>
        asArray(isPlainObject(definition) ? definition.hooks : null).some((hook) =>
          isManagedCommand(readCommand(hook))
        )
      )
    )
  )
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : []
}

function readCommand(hook: unknown): string | undefined {
  const command = isPlainObject(hook) ? hook.command : undefined
  return typeof command === 'string' ? command : undefined
}
