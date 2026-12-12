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
