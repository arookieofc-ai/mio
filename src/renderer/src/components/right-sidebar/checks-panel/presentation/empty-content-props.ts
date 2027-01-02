import type { ChecksPanelContextState } from '../review-state/use-checks-panel-context-state'
import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'
import type { ChecksPanelReviewState } from '../review-state/use-checks-panel-review-state'
import type { ChecksPanelComposerState } from '../review-actions/use-checks-panel-composer-state'
import type { ChecksPanelCreateReviewState } from '../review-actions/use-checks-panel-create-review'
import type { ChecksPanelBranchActionsState } from '../review-actions/use-checks-panel-branch-actions'
import type { ChecksPanelRefreshState } from '../refresh/use-checks-panel-manual-refresh'
import type { ChecksPanelCheckAndReviewActionsState } from '../review-actions/use-checks-panel-check-and-review-actions'

export type ChecksPanelEmptyContentModel = ChecksPanelContextState &
  ChecksPanelControllerState &
  ChecksPanelReviewState &
  ChecksPanelComposerState &
  ChecksPanelCreateReviewState &
  ChecksPanelBranchActionsState &
  ChecksPanelRefreshState &
  ChecksPanelCheckAndReviewActionsState
