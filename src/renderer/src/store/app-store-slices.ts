import type { StateCreator } from 'zustand'
import type { AppState } from './types'
import { createRepoSlice } from './repos/create-repo-slice'
import { createSparsePresetsSlice } from './slices/worktrees/create/sparse-presets'
import { createWorktreeSlice } from './slices/worktrees/create-worktree-slice'
import { createTerminalSlice } from './terminals/create-terminal-slice'
import { createTabsSlice } from './slices/tabs/create-tabs-slice'
import { createUISlice } from './slices/ui/create-ui-slice'
import { createSettingsSlice } from './slices/settings/create-settings-slice'
import { createKeybindingsSlice } from './slices/keybindings/keybindings'
import { createGitHubSlice } from './github/github'
import { createGitLabTodosSlice } from './slices/gitlab/gitlab-todos'
import { createHostedReviewSlice } from './slices/hosted-review/hosted-review'
import { createLinearSlice } from './slices/linear/linear'
import { createPreflightSlice } from './slices/preflight/preflight'
import { createJiraSlice } from './slices/jira/jira'
import { createEditorSlice } from './slices/editor/create-editor-slice'
import { createMemorySlice } from './slices/process-stats/memory'
import { createWorkspaceSpaceSlice } from './slices/workspace-cleanup/workspace-space'
import {
  createClaudeUsageSlice,
  createCodexUsageSlice,
  createMuseUsageSlice,
  createOpenCodeUsageSlice
} from './slices/usage/usage-provider-slices'
import { createBrowserSlice } from './slices/browser/create-browser-slice'
import { createRateLimitSlice } from './slices/usage/rate-limits'
import { createSshSlice } from './slices/ssh/create-ssh-slice'
import { createRuntimeEnvironmentSshSlice } from './slices/ssh/runtime-environment-ssh'
import { createWslHostsSlice } from './slices/wsl/wsl-hosts'
import { createAgentStatusSlice } from './slices/agent-status/agent-status'
import { createPaneForegroundAgentSlice } from './slices/agent-status/pane-authority/pane-foreground-agent'
import { createDiffCommentsSlice } from './slices/diff-comments/create-diff-comments-slice'
import { createDetectedAgentsSlice } from './slices/agent-inventory/create-detected-agents-slice'
import { createRuntimeDetectedAgentsSlice } from './slices/agent-inventory/runtime-detected-agents'
import { createWorktreeNavHistorySlice } from './slices/ui/workspace-navigation-history'
import { createWorkspaceCleanupSlice } from './slices/workspace-cleanup/create-workspace-cleanup-slice'
import { createWorkspaceCleanupBrowseSlice } from './slices/workspace-cleanup/workspace-cleanup-browse'
import { createRuntimeStatusSlice } from './slices/runtime-status/create-runtime-status-slice'
import { createPullRequestGenerationSlice } from './slices/hosted-review/generation/pull-request-generation'
import { createCommitMessageGenerationSlice } from './slices/hosted-review/generation/commit-message-generation'
import { createPinnedTabCloseConfirmSlice } from './slices/tabs/pinned-tab-close-confirm'
import { createRecentlyClosedTerminalTabsSlice } from './terminals/tabs/recently-closed-terminal-tabs'
import { createRecentlyClosedTabsSlice } from './slices/tabs/recently-closed-tabs'
import { createMioProfilesSlice } from './slices/mio-profiles/create-mio-profiles-slice'
import { createNewIssueDraftSlice } from './slices/task-creation/new-issue-draft'
import { createFeedbackDraftSlice } from './slices/feedback/feedback-draft'
import { createTaskCreationDraftsSlice } from './slices/task-creation/task-creation-drafts'
import { createRemoteServerUpdatesSlice } from './slices/runtime-host-updates/remote-server-updates'
import { createAgentCliUpdatesSlice } from './slices/runtime-host-updates/agent-cli-updates'
import { createTerminalQuickCommandHostsSlice } from './terminals/quick-commands/terminal-quick-command-hosts'
import { createStructuredSessionLaunchDirectorySlice } from './slices/agent-status/structured-sessions/structured-session-launch-directories'
import { createStructuredChatSleptAtSlice } from './slices/agent-status/structured-sessions/structured-chat-slept-at'
import { createStructuredChatCompanionWritesSlice } from './slices/agent-status/structured-sessions/structured-chat-companion-writes'
import { createWorkspaceAttentionSlice } from './slices/workspace-attention/workspace-attention-slice'
import { createEphemeralVmLifecycleSlice } from './slices/ephemeral-vm/ephemeral-vm-lifecycle'

type AppStoreSliceArgs = Parameters<StateCreator<AppState, [], []>>
type TerminalSliceOptions = Parameters<typeof createTerminalSlice>[3]

export function createAppStoreSlices(
  ...args: [...AppStoreSliceArgs, TerminalSliceOptions?]
): AppState {
  const [set, get, api, terminalOptions] = args
  return {
    ...createRepoSlice(set, get, api),
    ...createSparsePresetsSlice(set, get, api),
    ...createWorktreeSlice(set, get, api),
    ...createTerminalSlice(set, get, api, terminalOptions),
    ...createTabsSlice(set, get, api),
    ...createUISlice(set, get, api),
    ...createSettingsSlice(set, get, api),
    ...createKeybindingsSlice(set, get, api),
    ...createGitHubSlice(set, get, api),
    ...createHostedReviewSlice(set, get, api),
    ...createLinearSlice(set, get, api),
    ...createPreflightSlice(set, get, api),
    ...createJiraSlice(set, get, api),
    ...createEditorSlice(set, get, api),
    ...createMemorySlice(set, get, api),
    ...createWorkspaceSpaceSlice(set, get, api),
    ...createClaudeUsageSlice(set, get, api),
    ...createCodexUsageSlice(set, get, api),
    ...createOpenCodeUsageSlice(set, get, api),
    ...createMuseUsageSlice(set, get, api),
    ...createBrowserSlice(set, get, api),
    ...createRateLimitSlice(set, get, api),
    ...createSshSlice(set, get, api),
    ...createRuntimeEnvironmentSshSlice(set, get, api),
    ...createWslHostsSlice(set, get, api),
    ...createAgentStatusSlice(set, get, api),
    ...createPaneForegroundAgentSlice(set, get, api),
    ...createDiffCommentsSlice(set, get, api),
    ...createDetectedAgentsSlice(set, get, api),
    ...createRuntimeDetectedAgentsSlice(set, get, api),
    ...createWorktreeNavHistorySlice(set, get, api),
    ...createWorkspaceCleanupSlice(set, get, api),
    ...createWorkspaceCleanupBrowseSlice(set, get, api),
    ...createRuntimeStatusSlice(set, get, api),
    ...createPullRequestGenerationSlice(set, get, api),
    ...createCommitMessageGenerationSlice(set, get, api),
    ...createPinnedTabCloseConfirmSlice(set, get, api),
    ...createRecentlyClosedTerminalTabsSlice(set, get, api),
    ...createRecentlyClosedTabsSlice(set, get, api),
    ...createMioProfilesSlice(set, get, api),
    ...createNewIssueDraftSlice(set, get, api),
    ...createFeedbackDraftSlice(set, get, api),
    ...createTaskCreationDraftsSlice(set, get, api),
    ...createRemoteServerUpdatesSlice(set, get, api),
    ...createAgentCliUpdatesSlice(set, get, api),
    ...createTerminalQuickCommandHostsSlice(set, get, api),
    ...createStructuredSessionLaunchDirectorySlice(set, get, api),
    ...createStructuredChatSleptAtSlice(set, get, api),
    ...createStructuredChatCompanionWritesSlice(set, get, api),
    ...createWorkspaceAttentionSlice(set, get, api),
    ...createGitLabTodosSlice(set, get, api),
    ...createEphemeralVmLifecycleSlice(set, get, api)
  } satisfies AppState
}
