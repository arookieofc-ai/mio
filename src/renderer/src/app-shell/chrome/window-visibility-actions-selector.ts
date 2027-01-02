import { createAppActionSelector } from '../app-action-selector'
import type { AppState } from '../../store/types'

export type WindowVisibilityActions = Pick<
  AppState,
  | 'refreshAllGitHub'
  | 'reportVisibleGitHubPRRefreshCandidates'
  | 'bumpGitHubPRVisibleRefreshGeneration'
>

export const selectWindowVisibilityActions = createAppActionSelector<WindowVisibilityActions>(
  (state) => ({
    refreshAllGitHub: state.refreshAllGitHub,
    reportVisibleGitHubPRRefreshCandidates: state.reportVisibleGitHubPRRefreshCandidates,
    bumpGitHubPRVisibleRefreshGeneration: state.bumpGitHubPRVisibleRefreshGeneration
  })
)
