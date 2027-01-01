import type { OnDesktopEvent, OnDesktopSignal } from '../../desktop-contracts'
import type { UiTerminalSessionCommandEventApi } from './ui-terminal-session-command-event-api'
import type { JiraQuickFilterState } from '../../../jira/jira-quick-filters'
import type {
  JiraSavedFilterState,
  JiraSavedFilterMutation
} from '../../../jira/jira-saved-filters'
import type { BrowserTabCreateRequest } from '../../../browser/workspaces/browser-tab-create-request'
import type { MarkdownDocument } from '../../../file-listing/file-document'
import type { PersistedUIState } from '../../../mio-profiles/persisted-ui-state-types'
import type { RuntimeNavigationTarget } from '../../../remote-runtime/session-graph/runtime-navigation'
import type {
  ProjectMovePauseRequest,
  ProjectMovePauseResponse
} from '../../../project/move/project-move-pause'
import type { TerminalSurfaceCloseTarget } from '../../../workspace-layout/terminal-surfaces/terminal-surface-close-target'
import type { RuntimeActivateWorktreeEvent } from '../../../remote-runtime/session-graph/runtime-client-events'
import type { FeatureInteractionId } from '../../../feature-education/interactions/feature-interaction-catalog'
import type { KeybindingActionId } from '../../../keybindings/types'
import type { BrowserFindSource } from '../../../browser/guest-lifecycle/browser-find-source'
import type {
  BrowserHistoryNavigateCommand,
  BrowserPageCommandTarget,
  BrowserPageTabShortcut
} from '../../../browser/guest-lifecycle/browser-page-command-target'
import type { BrowserPageZoomCommand } from '../../../browser/site-settings/browser-page-zoom'
import type { OpenTasksEventPayload } from '../../../work-items/task-providers'
import type {
  TerminalTabCloseRequest,
  TerminalTabCloseResponse
} from '../../../workspace-layout/terminal-surfaces/terminal-tab-close'
import type { WorkspaceSleepNotice } from '../../../workspace/lifecycle/workspace-sleep'
import type {
  RemoteCliBrowserScopeQuery,
  RemoteCliBrowserScopeReply
} from '../../../browser/client-hosting/desktop-browser-bridge-protocol'

export type CloseActiveTabPayload = { sourceId: string }

export type UiCommandEventApi = UiTerminalSessionCommandEventApi & {
  getJiraQuickFilters?: () => Promise<JiraQuickFilterState>
  setJiraQuickFilters?: (state: JiraQuickFilterState) => Promise<JiraQuickFilterState>
  getJiraSavedFilters?: () => Promise<JiraSavedFilterState>
  mutateJiraSavedFilters?: (mutation: JiraSavedFilterMutation) => Promise<JiraSavedFilterState>
  get: () => Promise<PersistedUIState>
  set: (args: Partial<PersistedUIState>) => Promise<void>
  /** Unlike web set, rejects transport failures so the diff writer retries unacknowledged patches. */
  setWithAck?: (args: Partial<PersistedUIState>) => Promise<void>
  recordFeatureInteraction: (id: FeatureInteractionId, count?: number) => Promise<PersistedUIState>
  onStateChanged: OnDesktopEvent<PersistedUIState>
  onOpenSettings: OnDesktopSignal
  consumePendingOpenSettings: () => Promise<boolean>
  /** Main confirmed Quit Completely; consume the request before acting. */
  onQuitAndStopAllSessions: OnDesktopSignal
  /** Consumes the one-shot Quit Completely request; true at most once per request. */
  consumePendingQuitAndStopAllSessions: () => Promise<boolean>
  /** Tells main every session stopped; false when main still lists one and stays open. The web client never gets a request. */
  quitAfterStoppingAllSessions?: () => Promise<boolean>
  onOpenSkillShare: (callback: (shareId: string) => void) => () => void
  consumePendingSkillShare: () => Promise<string | null>
  /** Raw `mio://plugins/...` link; the renderer validates it. */
  onOpenPluginInstallLink: (callback: (link: string) => void) => () => void
  consumePendingPluginInstallLink: () => Promise<string | null>
  /** OS "Open With" Markdown/CSV/TSV documents; the local IPC name is retained. */
  onOpenMarkdownFiles: OnDesktopEvent<MarkdownDocument[]>
  consumePendingMarkdownFileOpens: () => Promise<MarkdownDocument[]>
  onOpenSetupGuide: OnDesktopSignal
  onOpenFeatureTour: OnDesktopSignal
  onOpenCrashReport: OnDesktopSignal
  onToggleAppearance?: OnDesktopEvent<
    'showTasksButton' | 'showAutomationsButton' | 'showMobileButton' | 'showTitlebarAppName'
  >
  onToggleLeftSidebar: OnDesktopSignal
  onToggleRightSidebar: OnDesktopSignal
  /** `openOnly` comes from the View menu item, which opens but never closes the palette. */
  onToggleWorktreePalette: (callback: (options?: { openOnly?: boolean }) => void) => () => void
  onToggleFloatingTerminal: OnDesktopSignal
  onTerminalShortcutCaptured: OnDesktopEvent<{ actionId: KeybindingActionId }>
  onOpenQuickOpen: OnDesktopSignal
  onToggleQuickCommandsMenu: OnDesktopSignal
  onOpenNewWorkspace: OnDesktopSignal
  onOpenWorkspaceBoard: OnDesktopSignal
  onOpenTasks: (callback: (data?: OpenTasksEventPayload) => void) => () => void
  onToggleAgentDashboard: OnDesktopSignal
  onJumpToWorktreeIndex: (callback: (index: number) => void) => () => void
  onJumpToTabIndex: (callback: (index: number) => void) => () => void
  onWorktreeHistoryNavigate: OnDesktopEvent<'back' | 'forward'>
  onRequestTabCreate: OnDesktopEvent<BrowserTabCreateRequest>
  replyTabCreate: (reply: { requestId: string; browserPageId?: string; error?: string }) => void
  /** Tells main this window can take browser tab requests: listening, with its workspaces restored. */
  browserTabRequestsReady: () => void
  /** Main asks whether a paired environment owns a workspace before running that host's CLI command. */
  onRequestRemoteCliBrowserScope: OnDesktopEvent<RemoteCliBrowserScopeQuery>
  replyRemoteCliBrowserScope: (reply: RemoteCliBrowserScopeReply) => void
  onRequestTabSetProfile: OnDesktopEvent<{
    requestId: string
    browserPageId: string
    profileId: string
    sessionPartition?: string
  }>
  replyTabSetProfile: (reply: { requestId: string; error?: string }) => void
  onRequestTabClose: OnDesktopEvent<{
    requestId: string
    tabId: string | null
    worktreeId?: string
  }>
  replyTabClose: (reply: {
    requestId: string
    error?: string
    code?: 'browser_tab_not_found'
  }) => void
  onBrowserPageTabShortcut: OnDesktopEvent<BrowserPageTabShortcut>
  onToggleProjectsCollapse: OnDesktopSignal
  onFocusBrowserAddressBar: OnDesktopEvent<BrowserPageCommandTarget>
  onShowBrowserHistory: OnDesktopEvent<BrowserPageCommandTarget>
  onFindInBrowserPage: (source: BrowserFindSource, callback: () => void) => () => void
  onReloadBrowserPage: OnDesktopEvent<BrowserPageCommandTarget>
  onBrowserHistoryNavigate: OnDesktopEvent<BrowserHistoryNavigateCommand>
  onBrowserPagePointerDown: OnDesktopEvent<BrowserPageCommandTarget>
  onZoomBrowserPage: OnDesktopEvent<BrowserPageZoomCommand>
  onScrollBrowserPage?: OnDesktopEvent<{ browserPageId: string; deltaX: number; deltaY: number }>
  onHardReloadBrowserPage: OnDesktopEvent<BrowserPageCommandTarget>
  onCloseActiveTab: (callback: (payload?: CloseActiveTabPayload) => void) => () => void
  onCloseFloatingItem: OnDesktopEvent<{ sourceId: string }>
  onSelectFloatingIndex: OnDesktopEvent<{ index: number }>
  onSwitchRecentTab: OnDesktopSignal
  onCtrlTabKeyDown: OnDesktopEvent<{ shiftKey: boolean }>
  onCtrlTabKeyUp: OnDesktopSignal
  onToggleStatusBar: OnDesktopSignal
  onDictationKeyDown: OnDesktopSignal
  onExportPdfRequested: OnDesktopSignal
  onAppMenuPaste: OnDesktopSignal
  onAppMenuSelectionAction: OnDesktopEvent<'copy' | 'select-all'>
  onAppMenuEditAction: OnDesktopEvent<'undo' | 'redo'>
  performNativeEditAction: (action: 'undo' | 'redo') => void
  onEditableContextPaste: OnDesktopEvent<{ plainTextOnly: boolean }>
  onActivateWorktree: OnDesktopEvent<Omit<RuntimeActivateWorktreeEvent, 'type' | 'navigation'>>
  onOpenDiffFromMobile: OnDesktopEvent<{
    worktreeId: string
    filePath: string
    relativePath: string
    staged: boolean
    oldPath?: string
    runtimeEnvironmentId?: string | null
    navigation?: RuntimeNavigationTarget
  }>
  onCloseTerminal: OnDesktopEvent<TerminalSurfaceCloseTarget>
  onTerminalTabCloseRequest: OnDesktopEvent<TerminalTabCloseRequest>
  respondTerminalTabClose: (response: TerminalTabCloseResponse) => void
  /** Follow main's workspace sleep even when another client requested it. */
  onWorkspaceSleep: OnDesktopEvent<WorkspaceSleepNotice>
  onProjectMovePause?: (
    callback: (request: ProjectMovePauseRequest) => void,
    onDisconnect?: () => void
  ) => () => void
  respondProjectMovePause?: (response: ProjectMovePauseResponse) => void
  /** Resumes the agents a workspace sleep parked, once the person wakes them here. */
  onResumeSleepingAgents: OnDesktopEvent<{ worktreeId: string }>
  onTerminalZoom: OnDesktopEvent<'in' | 'out' | 'reset'>
  onSystemResumed: OnDesktopSignal
}
