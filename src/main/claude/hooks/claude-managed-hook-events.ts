import type {
  HookCommandConfig,
  HookDefinition
} from '../../agent-hooks/installation/configuration/hook-config-schema'
import {
  claudeKnowsHookEvent,
  claudeKnowsStatusLine,
  claudeRunsAsyncPromptHook,
  claudeVersionReaches,
  parseClaudeCliVersion,
  type ClaudeHookEventName
} from '../cli-capabilities/claude-hook-event-versions'

function commandHooks() {
  return [{ type: 'command', command: '' }] as const
}

function commandEvent<Name extends ClaudeHookEventName>(eventName: Name) {
  return { eventName, definition: { hooks: commandHooks() } } as const
}

function matchedEvent<Name extends ClaudeHookEventName>(eventName: Name) {
  return { eventName, definition: { matcher: '*', hooks: commandHooks() } } as const
}

export const CLAUDE_EVENTS = [
  // SessionStart creates sidebar rows for resumed or idle sessions before the first prompt.
  commandEvent('SessionStart'),
  commandEvent('UserPromptSubmit'),
  commandEvent('Stop'),
  // OpenClaude emits StopFailure instead of Stop after API or model errors.
  commandEvent('StopFailure'),
  // Child lifecycles track background work; TeammateIdle parks teammates whose rosters stay running.
  commandEvent('SubagentStart'),
  commandEvent('SubagentStop'),
  commandEvent('TeammateIdle'),
  matchedEvent('PreToolUse'),
  matchedEvent('PostToolUse'),
  matchedEvent('PostToolUseFailure'),
  matchedEvent('PermissionRequest'),
  // Manual /compact may omit Stop; PostCompact clears the pane after completion.
  // PreCompact can fire on abort, so treating it as working would leave the pane stuck.
  commandEvent('PostCompact')
] as const

const CLAUDE_SESSION_END_EVENT = {
  eventName: 'SessionEnd',
  // Gate SessionEnd on measured delivery in 2.1.261, despite schema support since 1.0.85.
  installFrom: '2.1.261',
  definition: { hooks: commandHooks() }
} as const

// MCP elicitation dialogs block on the person (#25020); matcher is the MCP server name.
const CLAUDE_ELICITATION_EVENTS = [
  matchedEvent('Elicitation'),
  matchedEvent('ElicitationResult')
] as const

// A batch end releases a permission wait Claude denied itself, which fires no Post* hook.
const CLAUDE_POST_TOOL_BATCH_EVENT = commandEvent('PostToolBatch')

export const CLAUDE_MANAGED_EVENTS = [
  ...CLAUDE_EVENTS,
  ...CLAUDE_ELICITATION_EVENTS,
  CLAUDE_SESSION_END_EVENT,
  CLAUDE_POST_TOOL_BATCH_EVENT
] as const

export type ManagedHookEvent = {
  eventName: string
  definition: Omit<HookDefinition, 'hooks'>
}

export type ClaudeManagedHookPlan = {
  install: readonly ManagedHookEvent[]
  /** Retire only Mio entries, preserving user hooks. */
  retire: readonly ManagedHookEvent[]
  /** Retire removes only Mio's entry; leave preserves the entire slot. */
  statusLine: 'install' | 'retire' | 'leave'
  /** Events whose `async` the plan owns (true: Claude runs it without waiting; it only notifies Mio). */
  asyncByEvent?: Readonly<Record<string, boolean>>
}

export function getClaudeManagedHookPlan(
  claudeVersion: string | null | undefined
): ClaudeManagedHookPlan {
  const install = CLAUDE_MANAGED_EVENTS.filter(
    (event) =>
      claudeKnowsHookEvent(claudeVersion, event.eventName) &&
      (!('installFrom' in event) || claudeVersionReaches(claudeVersion, event.installFrom))
  )
  // A failed version probe must not retire entries installed using a known version.
  const retire =
    parseClaudeCliVersion(claudeVersion) === null
      ? []
      : CLAUDE_MANAGED_EVENTS.filter((event) => !install.includes(event))
  return {
    install,
    retire,
    statusLine: claudeKnowsStatusLine(claudeVersion) ? 'install' : 'retire',
    // Claude holds the model request for a blocking prompt hook; the listener orders a prompt event that lands late.
    asyncByEvent: { UserPromptSubmit: claudeRunsAsyncPromptHook(claudeVersion) }
  }
}

// OpenClaude statusline data would be misattributed to Claude; leave its slot alone.
export const OPENCLAUDE_MANAGED_HOOK_PLAN: ClaudeManagedHookPlan = {
  install: CLAUDE_EVENTS,
  retire: [CLAUDE_SESSION_END_EVENT, CLAUDE_POST_TOOL_BATCH_EVENT],
  statusLine: 'leave'
}

/** A plan-owned `async` replaces any earlier value, so a downgrade drops it; other events keep a user's choice. */
export function withPlannedAsync(
  plan: ClaudeManagedHookPlan,
  eventName: string,
  hook: HookCommandConfig,
  keepPrevious: (hook: HookCommandConfig) => HookCommandConfig
): HookCommandConfig {
  const planned = plan.asyncByEvent?.[eventName]
  if (planned === undefined) {
    return keepPrevious(hook)
  }
  const { async: _async, ...rest } = hook
  return planned ? { ...rest, async: true } : rest
}
