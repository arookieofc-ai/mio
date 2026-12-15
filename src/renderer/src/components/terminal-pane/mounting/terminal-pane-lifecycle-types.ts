import type { HttpLinkRoutingPreferenceRequester as TerminalLinkRoutingPreferenceRequester } from '@/lib/browser/navigation/http-link-destinations'
import type { PanePtyLifecycleDeps } from '../pty-connection/pty-connection-deps'
import type { PanePtyBinding } from '../pty-connection/pane-pty-binding'
import type { IDisposable } from '@xterm/xterm'
import type { ParsedAgentStatusPayload } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { TerminalLayoutSnapshot } from '../../../../../shared/workspace-layout/terminal-tab-types'
import type {
  PaneExternalDropHandler,
  PaneExternalDropResolver
} from '@/lib/pane-manager/pane-manager-types'
import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import type { EffectiveMacOptionAsAlt } from '@/lib/keyboard-layout/detect-option-as-alt'
import type { PaneCwdMap } from '../layout/split/resolve-split-cwd'
import type { PtyPaneStartup } from '../pty-connection/startup/pty-pane-startup'
import type { TerminalLinkActionRequester } from '../links/terminal-link-action-request'

import type { DetachTerminalPaneToNewTab } from '../layout/detach/terminal-pane-tab-detach'

export type TerminalPaneStartup = Exclude<PtyPaneStartup, null>

export type TerminalPaneIssueCommandSplit = {
  command: string
  env?: Record<string, string>
}

export type UseTerminalPaneLifecycleDeps = PanePtyLifecycleDeps<ParsedAgentStatusPayload> & {
  /** Split pane runs the repo's issue-automation command with the issue number interpolated. */
  issueCommandSplit?: TerminalPaneIssueCommandSplit | null
  consumeTabIssueCommandSplit: (tabId: string) => void
  isActive: boolean
  isVisible: boolean
  systemPrefersDark: boolean
  settings: GlobalSettings | null | undefined
  settingsRef: React.RefObject<GlobalSettings | null | undefined>
  requestOpenLinksInAppPreference: TerminalLinkRoutingPreferenceRequester
  requestTerminalLinkAction: TerminalLinkActionRequester
  /** Resolved Option-as-Alt: `'auto'` already mapped via the layout probe. */
  effectiveMacOptionAsAlt: EffectiveMacOptionAsAlt
  effectiveMacOptionAsAltRef: React.RefObject<EffectiveMacOptionAsAlt>
  initialLayoutRef: React.RefObject<TerminalLayoutSnapshot>
  clearedScrollbackLeafIdsRef?: React.RefObject<Set<string>>
  managerRef: React.RefObject<PaneManager | null>
  getTabWideAgentHintLeafId: () => string | null
  containerRef: React.RefObject<HTMLDivElement | null>
  expandedStyleSnapshotRef: React.MutableRefObject<
    Map<HTMLElement, { display: string; flex: string }>
  >
  /** Per-pane live cwd (from the OSC 7 handler). */
  paneCwdRef: React.RefObject<PaneCwdMap>
  panePtyBindingsRef: React.RefObject<
    Map<number, IDisposable & Partial<Pick<PanePtyBinding, 'getOwnerContext'>>>
  >
  setTabPaneExpanded: (tabId: string, expanded: boolean) => void
  setTabCanExpandPane: (tabId: string, canExpand: boolean) => void
  setExpandedPane: (paneId: number | null) => void
  syncExpandedLayout: () => void
  restructureWhileUnzoomed: (restructure: () => void) => void
  persistLayoutSnapshot: () => void
  showPaneTitle: (paneId: number, title: string | null) => void
  setPaneTitles: React.Dispatch<React.SetStateAction<Record<number, string>>>
  paneTitlesRef: React.RefObject<Record<number, string>>
  setRenamingPaneId: React.Dispatch<React.SetStateAction<number | null>>
  // Why: managerRef.getPanes() isn't reactive, so this dispatcher ticks effects when panes split/close.
  setPaneCount: React.Dispatch<React.SetStateAction<number>>
  // Why: same pane count != same geometry (drag-reorder moves without resizing).
  setPaneLayoutRevision: React.Dispatch<React.SetStateAction<number>>
  resolveExternalPaneDropTarget?: PaneExternalDropResolver
  onExternalPaneDrop?: PaneExternalDropHandler
  detachPaneToNewTab?: DetachTerminalPaneToNewTab
}

export type MountedTerminalPaneLifecycleDeps = UseTerminalPaneLifecycleDeps & {
  mountedManager: PaneManager | null
}
