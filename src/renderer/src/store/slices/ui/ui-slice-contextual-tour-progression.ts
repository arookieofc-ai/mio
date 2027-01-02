import type { AppState } from '../../types'
import type { FeatureInteractionId } from '../../../../../shared/feature-education/interactions/feature-interaction-catalog'

export function getContextualTourProgressionForFeatureInteraction(
  _state: AppState,
  _id: FeatureInteractionId
):
  | 'advance'
  | 'complete'
  | 'reveal-sidebar-and-advance'
  | 'advance-to-next-step'
  | 'reveal-sidebar'
  | null {
  return null
}
