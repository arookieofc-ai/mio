import { memo, useCallback, useContext, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import type { Tab, TabGroup } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import { useAppStore } from '../../../store/index'
import { useWindowBackdropActive } from '@/app-shell/appearance/window-backdrop'
import {
  ChatOverlayHostContext,
  selectDockedChatGroupId,
  selectDockedChatSidebarVisible
} from '@/app-shell/sidebar-chat-dock'
import {
  findActivityTerminalPortal,
  type ActivityTerminalPortalTarget
} from '../../activity/terminal-portal/activity-terminal-portal'
import type { HiddenTerminalPrewarm } from '../controller/terminal-pane-types'
import { shouldMountBackgroundWorktreeTab } from '../../terminal/workspace-mounting/background-terminal-worktree-mount'
import { withUnadmittedMountTabIds } from '../../terminal/workspace-mounting/unadmitted-background-mount-tabs'
import { useNativeChatToggleShortcut } from '../../native-chat/pane/routing/use-native-chat-toggle-shortcut'
import { RetainedPaneHost } from '../../tab-group/retained-pane/RetainedPaneHost'
import { TerminalOverlaySlot } from './TerminalOverlaySlot'
import { captureWorkspaceEmptiedReaction } from '../../../lib/workspace/tabs/close/workspace-emptied-reaction'
import { TerminalRestoringPlaceholder } from './TerminalRestoringPlaceholder'
import { useTerminalTabColdParking } from '../parking/lifecycle/use-terminal-tab-cold-parking'

type TerminalOverlayAssignment = {
  unifiedTabId: string
  groupId: string
  isActiveInGroup: boolean
}

const EMPTY_TERMINAL_TABS: readonly TerminalTab[] = []
const EMPTY_UNIFIED_TABS: readonly Tab[] = []
const EMPTY_GROUPS: readonly TabGroup[] = []
const EMPTY_ACTIVITY_PORTALS: ActivityTerminalPortalTarget[] = []

const TerminalPaneOverlayLayer = memo(function TerminalPaneOverlayLayer({
  worktreeId,
  worktreePath,
  isWorktreeActive,
  coldParkTerminalPanes = false,
  isForceParked = false,
  shouldMeasureHiddenWorktree = false,
  hiddenTerminalPrewarm = null,
  activityTerminalPortals = EMPTY_ACTIVITY_PORTALS,
  backgroundMountTabIds = null,
  activationDeferredMountTabIds = null,
  ownsNativeChatToggleShortcut = true
}: {
  worktreeId: string
  worktreePath: string
  isWorktreeActive: boolean
  coldParkTerminalPanes?: boolean
  /** Retention-budget force-park keeps eviction-exempt tabs mounted. */
  isForceParked?: boolean
  shouldMeasureHiddenWorktree?: boolean
  /** Hover intent: lay out (and later render) group-visible terminals while hidden. */
  hiddenTerminalPrewarm?: HiddenTerminalPrewarm | null
  activityTerminalPortals?: ActivityTerminalPortalTarget[]
  /** Targeted mounts connect only these terminal tabs. */
  backgroundMountTabIds?: ReadonlySet<string> | null
  /** Activation-deferred or startup-held tabs; they have no pane, so parked watchers observe them at once. */
  activationDeferredMountTabIds?: ReadonlySet<string> | null
  /** Grant global keyboard chords to one workspace even when another overlay workspace remains visible. */
  ownsNativeChatToggleShortcut?: boolean
}): React.JSX.Element | null {
  const chatOverlayHost = useContext(ChatOverlayHostContext)
  const {
    terminalTabs,
    unifiedTabs,
    groups,
    activeGroupId,
    dockedChatGroupId,
    dockedChatSidebarVisible
  } = useAppStore(
    useShallow((state) => ({
      terminalTabs: state.tabsByWorktree[worktreeId] ?? EMPTY_TERMINAL_TABS,
      unifiedTabs: state.unifiedTabsByWorktree[worktreeId] ?? EMPTY_UNIFIED_TABS,
      groups: state.groupsByWorktree[worktreeId] ?? EMPTY_GROUPS,
      activeGroupId: state.activeGroupIdByWorktree[worktreeId],
      dockedChatGroupId: selectDockedChatGroupId(state, worktreeId),
      dockedChatSidebarVisible: selectDockedChatSidebarVisible(state)
    }))
  )
  const focusGroup = useAppStore((state) => state.focusGroup)
  const consumeSuppressedPtyExit = useAppStore((state) => state.consumeSuppressedPtyExit)

  useNativeChatToggleShortcut(worktreeId, isWorktreeActive && ownsNativeChatToggleShortcut)

  const captureEmptiedReaction = useCallback(
    () => captureWorkspaceEmptiedReaction(worktreeId),
    [worktreeId]
  )

  const backdropActive = useWindowBackdropActive()
  const focusOwningGroup = useCallback(
    (groupId: string) => focusGroup(worktreeId, groupId),
    [focusGroup, worktreeId]
  )

  const groupActiveTabById = useMemo(() => {
    const lookup: Record<string, string | null | undefined> = {}
    for (const group of groups) {
      lookup[group.id] = group.activeTabId
    }
    return lookup
  }, [groups])

  const assignments = useMemo(() => {
    const entries = new Map<string, TerminalOverlayAssignment>()
    for (const tab of unifiedTabs) {
      if (tab.contentType !== 'terminal') {
        continue
      }
      entries.set(tab.entityId, {
        unifiedTabId: tab.id,
        groupId: tab.groupId,
        isActiveInGroup: groupActiveTabById[tab.groupId] === tab.id
      })
    }
    return entries
  }, [groupActiveTabById, unifiedTabs])

  const activeTerminalTabId = useMemo(() => {
    if (!activeGroupId) {
      return null
    }
    for (const [terminalTabId, assignment] of assignments) {
      if (assignment.groupId === activeGroupId && assignment.isActiveInGroup) {
        return terminalTabId
      }
    }
    return null
  }, [activeGroupId, assignments])

  const parkedEquivalentMountTabIds = useMemo(
    () =>
      withUnadmittedMountTabIds(activationDeferredMountTabIds, backgroundMountTabIds, terminalTabs),
    [activationDeferredMountTabIds, backgroundMountTabIds, terminalTabs]
  )

  const parkedTerminalTabIds = useTerminalTabColdParking({
    worktreeId,
    terminalTabs,
    assignments,
    isWorktreeActive,
    activeTerminalTabId,
    coldParkTerminalPanes,
    isForceParked,
    shouldMeasureHiddenWorktree,
    activityTerminalPortals,
    parkedEquivalentMountTabIds
  })

  if (!worktreePath) {
    return null
  }

  const isGroupVisibleOnScreen = (groupId: string | undefined): boolean =>
    dockedChatGroupId !== null && groupId === dockedChatGroupId ? dockedChatSidebarVisible : true
  const visibleGroupCount = dockedChatGroupId
    ? groups.filter((group) => group.id !== dockedChatGroupId).length
    : groups.length

  const content = (
    <>
      {terminalTabs.map((terminalTab) => {
        const assignment = assignments.get(terminalTab.id)
        const isDocked = dockedChatGroupId !== null && assignment?.groupId === dockedChatGroupId
        const isVisible = Boolean(
          isWorktreeActive &&
          assignment?.isActiveInGroup &&
          isGroupVisibleOnScreen(assignment?.groupId)
        )
        if (!shouldMountBackgroundWorktreeTab(backgroundMountTabIds, terminalTab.id)) {
          // Only startup holds remain visible here; other visible deferred tabs are admitted in this render.
          return isVisible ? (
            <RetainedPaneHost
              key={terminalTab.id}
              groupId={assignment?.groupId}
              isVisible
              onFocusOwningGroup={focusOwningGroup}
            >
              <TerminalRestoringPlaceholder />
            </RetainedPaneHost>
          ) : null
        }
        const isActive = Boolean(isVisible && assignment?.groupId === activeGroupId)
        const activityTerminalPortal = findActivityTerminalPortal(activityTerminalPortals, {
          worktreeId,
          tabId: terminalTab.id
        })
        if (parkedTerminalTabIds.has(terminalTab.id)) {
          return null
        }
        return (
          <TerminalOverlaySlot
            key={terminalTab.id}
            terminalTabId={terminalTab.id}
            terminalGeneration={terminalTab.generation}
            worktreeId={worktreeId}
            worktreePath={worktreePath}
            startupCwd={terminalTab.startupCwd}
            groupId={assignment?.groupId}
            isWorktreeActive={isWorktreeActive}
            isVisible={isVisible}
            isActive={isActive}
            hiddenPrewarm={assignment?.isActiveInGroup === true ? hiddenTerminalPrewarm : null}
            // Why not over a backdrop: group dimming also fades terminal and chat text.
            dimmed={!isDocked && visibleGroupCount > 1 && isVisible && !isActive && !backdropActive}
            activityTerminalPortal={activityTerminalPortal}
            onFocusOwningGroup={focusOwningGroup}
            consumeSuppressedPtyExit={consumeSuppressedPtyExit}
            captureEmptiedReaction={captureEmptiedReaction}
          />
        )
      })}
    </>
  )
  // Portal workspace terminals into the shared shell host so docked CLI terminals anchor in the right sidebar without remounting.
  return chatOverlayHost && worktreeId !== FLOATING_TERMINAL_WORKTREE_ID
    ? createPortal(content, chatOverlayHost)
    : content
})

export default TerminalPaneOverlayLayer
