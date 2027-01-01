import { usePaneTitleRenameActions } from '../titles/use-pane-title-rename-actions'
import { useCallback, useEffect } from 'react'
import { useTerminalPaneContextMenu } from '../context-menu/use-terminal-pane-context-menu'
import type { TerminalPaneMountedController } from '../mounting/use-terminal-pane-lifecycle-stage'
import { useTerminalQuickCommandHosts } from '@/lib/terminal/quick-commands/use-terminal-quick-command-hosts'
import { useVisibleTerminalQuickCommandHosts } from '@/lib/terminal/quick-commands/use-visible-terminal-quick-command-hosts'

export function useTerminalPaneContextActions(controller: TerminalPaneMountedController) {
  const { managerRef, quickCommandRepoId, worktreeId } = controller
  const rename = usePaneTitleRenameActions(controller)

  const contextMenu = useTerminalPaneContextMenu({
    tabId: controller.tabId,
    managerRef,
    paneTransportsRef: controller.paneTransportsRef,
    paneCwdRef: controller.paneCwdRef,
    containerRef: controller.containerRef,
    worktreeId,
    groupId: controller.quickCommandGroupId,
    fallbackCwd: controller.cwd ?? '',
    toggleExpandPane: controller.toggleExpandPane,
    expandedPaneIdRef: controller.expandedPaneIdRef,
    onRequestClosePane: controller.handleRequestClosePane,
    onClearPaneScrollback: controller.clearPaneScrollback,
    onSetTitle: controller.handleStartRename,
    onClearPaneTitle: controller.handleClearPaneTitleShortcut,
    onPasteError: controller.setTerminalError,
    onAgentSessionForkReady: controller.setAgentSessionFork,
    onAgentSessionContinuationReady: controller.setAgentSessionContinuation,
    forceBracketedMultilineTextPaste: controller.forceBracketedMultilineTextPaste,
    rightClickToPaste: controller.rightClickToPaste
  })
  const {
    executionHostId: quickCommandExecutionHostId,
    hosts: quickCommandHosts,
    refreshRemoteHost: refreshQuickCommandRemoteHost,
    remoteHostLoadFailed: quickCommandHostLoadFailed,
    remoteHostPending: quickCommandHostOwnershipPending
  } = useTerminalQuickCommandHosts(worktreeId, contextMenu.open)
  const visibleQuickCommandHosts = useVisibleTerminalQuickCommandHosts(
    quickCommandHosts,
    quickCommandExecutionHostId,
    quickCommandRepoId
  )
  useEffect(() => {
    if (contextMenu.open) {
      refreshQuickCommandRemoteHost()
    }
  }, [contextMenu.open, refreshQuickCommandRemoteHost])
  const getContextMenuLeafId = useCallback((): string | null => {
    const paneId = contextMenu.menuPaneId
    const manager = managerRef.current
    if (!manager) {
      return null
    }
    if (paneId !== null) {
      return manager.getPanes().find((pane) => pane.id === paneId)?.leafId ?? null
    }
    return manager.getActivePane()?.leafId ?? null
  }, [contextMenu.menuPaneId, managerRef])
  const contextMenuLeafId = getContextMenuLeafId()

  return {
    ...rename,
    contextMenu,
    refreshQuickCommandRemoteHost,
    quickCommandHostLoadFailed,
    quickCommandHostOwnershipPending,
    visibleQuickCommandHosts,
    getContextMenuLeafId,
    contextMenuLeafId
  }
}

export type TerminalPaneContextController = TerminalPaneMountedController &
  ReturnType<typeof useTerminalPaneContextActions>
