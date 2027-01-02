import { readPaneKeyTimestampRecord } from '../../../../../shared/agent-session/view/pane-key-timestamp-record'
import type { PersistedUIState } from '../../../../../shared/mio-profiles/persisted-ui-state-types'
import type {
  TaskResumeState,
  TaskViewPresetId
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import type { UISlice } from './ui-slice-contract'

export { mergeFeatureInteractionState } from '../../../../../shared/feature-education/interactions/feature-interactions'
export { mergeContextualTourSeenIds } from '../../../../../shared/feature-education/contextual-tours/contextual-tours'

const VALID_TASK_PRESETS = new Set<TaskViewPresetId>([
  'all',
  'issues',
  'review',
  'my-issues',
  'my-prs',
  'prs'
])
const VALID_LINEAR_PRESETS = new Set<NonNullable<TaskResumeState['linearPreset']>>([
  'assigned',
  'created',
  'all',
  'completed'
])
const VALID_LINEAR_MODES = new Set<NonNullable<TaskResumeState['linearMode']>>([
  'issues',
  'projects',
  'views',
  'in-mio'
])
const VALID_JIRA_PRESETS = new Set<NonNullable<TaskResumeState['jiraPreset']>>([
  'assigned',
  'reported',
  'all',
  'done'
])

export function sanitizeTaskResumeState(value: unknown): TaskResumeState | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const input = value as Record<string, unknown>
  const next: TaskResumeState = {}
  if (input.githubMode === 'items' || input.githubMode === 'project') {
    next.githubMode = input.githubMode
  }
  if (input.githubItemsPreset === null) {
    next.githubItemsPreset = null
  } else if (
    typeof input.githubItemsPreset === 'string' &&
    VALID_TASK_PRESETS.has(input.githubItemsPreset as TaskViewPresetId)
  ) {
    next.githubItemsPreset = input.githubItemsPreset as TaskViewPresetId
  }
  if (typeof input.githubItemsQuery === 'string') {
    next.githubItemsQuery = input.githubItemsQuery
  }
  if (
    typeof input.linearPreset === 'string' &&
    VALID_LINEAR_PRESETS.has(input.linearPreset as NonNullable<TaskResumeState['linearPreset']>)
  ) {
    next.linearPreset = input.linearPreset as NonNullable<TaskResumeState['linearPreset']>
  }
  if (
    typeof input.linearMode === 'string' &&
    VALID_LINEAR_MODES.has(input.linearMode as NonNullable<TaskResumeState['linearMode']>)
  ) {
    next.linearMode = input.linearMode as NonNullable<TaskResumeState['linearMode']>
  }
  if (typeof input.linearQuery === 'string') {
    next.linearQuery = input.linearQuery
  }
  if (input.linearContext && typeof input.linearContext === 'object') {
    const context = input.linearContext as Record<string, unknown>
    if (
      (context.kind === 'project' || context.kind === 'view') &&
      typeof context.id === 'string' &&
      context.id.trim() &&
      typeof context.workspaceId === 'string' &&
      context.workspaceId.trim() &&
      context.workspaceId !== 'all'
    ) {
      next.linearContext = {
        kind: context.kind,
        id: context.id,
        workspaceId: context.workspaceId,
        model: context.model === 'issue' || context.model === 'project' ? context.model : undefined
      }
    }
  }
  if (
    typeof input.jiraPreset === 'string' &&
    VALID_JIRA_PRESETS.has(input.jiraPreset as NonNullable<TaskResumeState['jiraPreset']>)
  ) {
    next.jiraPreset = input.jiraPreset as NonNullable<TaskResumeState['jiraPreset']>
  }
  if (typeof input.jiraQuery === 'string') {
    next.jiraQuery = input.jiraQuery
  }
  return Object.keys(next).length > 0 ? next : undefined
}

/** One-shot notices: only an explicit true counts as seen or dismissed. */
export function hydrateOneShotNoticesSeen(
  ui: PersistedUIState
): Pick<
  UISlice,
  | 'usageEmptyStateDismissed'
  | 'codexTerminalServerIsolationNoticeSeen'
  | 'codexSharedSettingsNoticeSeen'
  | 'worktreeCardsUpdateNoticeSeen'
  | 'worktreeCardsIntroNoticeSeen'
  | 'threadsStatusTipSeen'
  | 'claudeDiffPanelNoticeSeen'
> {
  return {
    // Default false so existing users still see the usage CTA.
    usageEmptyStateDismissed: ui.usageEmptyStateDismissed === true,
    codexTerminalServerIsolationNoticeSeen: ui.codexTerminalServerIsolationNoticeSeen === true,
    codexSharedSettingsNoticeSeen: ui.codexSharedSettingsNoticeSeen === true,
    worktreeCardsUpdateNoticeSeen: ui.worktreeCardsUpdateNoticeSeen === true,
    worktreeCardsIntroNoticeSeen: ui.worktreeCardsIntroNoticeSeen === true,
    threadsStatusTipSeen: ui.threadsStatusTipSeen === true,
    claudeDiffPanelNoticeSeen: ui.claudeDiffPanelNoticeSeen === true
  }
}

// Keep all valid input until verified aliases have had a chance to move.
export function hydrateAgentReadState(
  ui: PersistedUIState
): Pick<
  UISlice,
  'acknowledgedAgentsByPaneKey' | 'activityClearedAtByPaneKey' | 'manuallyUnreadTurnsByPaneKey'
> {
  return {
    acknowledgedAgentsByPaneKey: readPaneKeyTimestampRecord(ui.acknowledgedAgentsByPaneKey),
    activityClearedAtByPaneKey: readPaneKeyTimestampRecord(ui.activityClearedAtByPaneKey),
    manuallyUnreadTurnsByPaneKey: readPaneKeyTimestampRecord(ui.manuallyUnreadTurnsByPaneKey)
  }
}
