import type { TuiAgent } from '../catalog/tui-agent'
import { isTuiAgent } from '../catalog/tui-agent-config'
import { filterEnabledTuiAgents, TUI_AGENT_AUTO_PICK_ORDER } from '../catalog/tui-agent-selection'
import type { AgentPickerEntry } from './agent-launch-picker'
import { agentMenuRowReady, type NewTabAgentMenuRow } from './agent-launch-picker-rows'
import { filterAgentPickerEntries } from './agent-launch-picker-search'

/**
 * Enabled agents detected on the host, in `order` (default `TUI_AGENT_AUTO_PICK_ORDER`).
 * Null-safe: null or undefined `detected` yields `[]` (plus `kept` when given).
 */
export function listedAgentIds(args: {
  detected: Iterable<unknown> | null | undefined
  disabled?: unknown
  order?: readonly TuiAgent[]
  kept?: TuiAgent | Iterable<TuiAgent> | null
}): TuiAgent[] {
  const order = args.order ?? TUI_AGENT_AUTO_PICK_ORDER
  const detectedSet = new Set<TuiAgent>()
  if (args.detected) {
    for (const item of args.detected) {
      if (isTuiAgent(item)) {
        detectedSet.add(item)
      }
    }
  }
  const keptSet = new Set<TuiAgent>()
  if (typeof args.kept === 'string') {
    keptSet.add(args.kept)
  } else if (args.kept) {
    for (const item of args.kept) {
      keptSet.add(item)
    }
  }
  const disabled = Array.isArray(args.disabled)
    ? args.disabled
    : args.disabled instanceof Set
      ? [...args.disabled]
      : null
  const enabledDetected = new Set(
    filterEnabledTuiAgents(order, disabled).filter((agent) => detectedSet.has(agent))
  )
  return order.filter((agent) => enabledDetected.has(agent) || keptSet.has(agent))
}

function agentListed(
  rows: readonly NewTabAgentMenuRow[],
  agent: TuiAgent,
  kept: boolean,
  hasSurface?: boolean
): boolean {
  let launchable = false
  for (const row of rows) {
    if (row.agent !== agent) {
      continue
    }
    if (agentMenuRowReady(row)) {
      return true
    }
    if (row.kind !== 'chat-unavailable') {
      launchable = true
    }
  }
  return kept && (hasSurface ?? launchable)
}

/**
 * Unsearched, a menu lists only agents the host launches as it is now, plus `kept` when it has
 * a launchable row; a query or a host with none ready keeps all rows.
 */
export function listAgentMenuRows(
  rows: readonly NewTabAgentMenuRow[],
  query = '',
  kept?: TuiAgent
): NewTabAgentMenuRow[] {
  if (query.trim() || !rows.some(agentMenuRowReady)) {
    return [...rows]
  }
  return rows.filter((row) => agentListed(rows, row.agent, row.agent === kept))
}

/**
 * Unsearched, a picker lists only agents the host launches as it is now, so the many it lacks
 * never flood it; a query finds any agent by name. `kept` are the agents in use, which stay only
 * when they have a launchable surface, and a host with none ready lists them all.
 */
export function listAgentPickerEntries(
  entries: readonly AgentPickerEntry[],
  query: string,
  kept: readonly (TuiAgent | null | undefined)[] = []
): AgentPickerEntry[] {
  const matched = filterAgentPickerEntries(entries, query)
  if (query.trim() || !matched.some((entry) => entry.rows.some(agentMenuRowReady))) {
    return matched
  }
  return matched.filter((entry) =>
    agentListed(entry.rows, entry.agent, kept.includes(entry.agent), entry.surfaces.length > 0)
  )
}
