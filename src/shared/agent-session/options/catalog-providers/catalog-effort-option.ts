import type { SessionOptionSelectChoice } from '../../../native-chat/input/native-chat-session-options'
import type { CatalogOption, CatalogOptionApply } from './agent-session-option-catalog-types'

export function catalogEffortOption(
  choices: SessionOptionSelectChoice[],
  defaultValue: string,
  apply: CatalogOptionApply,
  label = 'Reasoning effort'
): CatalogOption {
  return {
    id: 'effort',
    label,
    category: 'thought_level',
    kind: { type: 'select', choices, defaultValue },
    apply
  }
}

const CATALOG_EFFORT_LABELS = {
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra',
  auto: 'Auto'
} as const

/** A fresh set of choices; providers retain their own order and any nonstandard labels. */
export function catalogEffortChoices(
  ...values: (keyof typeof CATALOG_EFFORT_LABELS)[]
): SessionOptionSelectChoice[] {
  return values.map((value) => ({ value, label: CATALOG_EFFORT_LABELS[value] }))
}
