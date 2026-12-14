import {
  KEYBINDING_DEFINITIONS,
  agentTabActionId
} from '../../../../../shared/keybindings/definitions'
import type {
  KeybindingActionId,
  KeybindingDefinition
} from '../../../../../shared/keybindings/types'
import { normalizeDisabledTuiAgents } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { groupedBy } from '../../../../../shared/collections/grouped-by'
import { localizeKeybindingDefinition } from './keybinding-title-copy'

export type ShortcutGroup = {
  title: string
  items: KeybindingDefinition[]
}

export const EMPTY_DISABLED_TUI_AGENTS: readonly TuiAgent[] = []

export function disabledAgentTabActionIds(
  disabledTuiAgents: readonly TuiAgent[]
): KeybindingActionId[] {
  return normalizeDisabledTuiAgents(disabledTuiAgents).map((agent) => agentTabActionId(agent))
}

export function groupDefinitions(
  disabledTuiAgents: readonly TuiAgent[],
  additionalDefinitions: readonly KeybindingDefinition[] = []
): ShortcutGroup[] {
  // Hide launch bindings for disabled agents because those chords cannot launch them.
  const hiddenAgentActionIds = new Set(disabledAgentTabActionIds(disabledTuiAgents))
  const visible = [...KEYBINDING_DEFINITIONS, ...additionalDefinitions]
    .filter((definition) => !hiddenAgentActionIds.has(definition.id))
    .map(localizeKeybindingDefinition)
  const groups = groupedBy(visible, (item) => item.group)
  return Array.from(groups, ([title, items]) => ({ title, items }))
}
