import { useTerminalPaneStoreActions } from '../controller/use-terminal-pane-store-actions'
import { useTerminalPaneLifecycle } from '../controller/use-terminal-pane-lifecycle'
import type { TerminalPaneCloseController } from '../layout/close/use-terminal-pane-close-actions'

export function useTerminalPaneLifecycleStage(controller: TerminalPaneCloseController) {
  const { getTabWideAgentHintLeafIdRef } = controller
  const { consumeSuppressedPtyExit, isPtyShutdownPending } = useTerminalPaneStoreActions()

  const mount = useTerminalPaneLifecycle({
    tabId: controller.tabId,
    worktreeId: controller.worktreeId,
    cwd: controller.cwd,
    startup: controller.startup,
    issueCommandSplit: controller.issueCommandSplit,
    consumeTabIssueCommandSplit: controller.consumeTabIssueCommandSplit,
    isActive: controller.isActive,
    isVisible: controller.isRendererVisible,
    systemPrefersDark: controller.systemPrefersDark,
    settings: controller.settings,
    settingsRef: controller.settingsRef,
    requestOpenLinksInAppPreference: controller.requestOpenLinksInAppPreference,
    requestTerminalLinkAction: controller.requestTerminalLinkAction,
    effectiveMacOptionAsAlt: controller.effectiveMacOptionAsAlt,
    effectiveMacOptionAsAltRef: controller.macOptionAsAltRef,
    initialLayoutRef: controller.initialLayoutRef,
    clearedScrollbackLeafIdsRef: controller.clearedScrollbackLeafIdsRef,
    managerRef: controller.managerRef,
    getTabWideAgentHintLeafId: () => getTabWideAgentHintLeafIdRef.current(),
    containerRef: controller.containerRef,
    expandedStyleSnapshotRef: controller.expandedStyleSnapshotRef,
    paneTransportsRef: controller.paneTransportsRef,
    paneCwdRef: controller.paneCwdRef,
    paneMode2031Ref: controller.paneMode2031Ref,
    paneKittyKeyboardModesRef: controller.paneKittyKeyboardModesRef,
    paneLastThemeModeRef: controller.paneLastThemeModeRef,
    panePtyBindingsRef: controller.panePtyBindingsRef,
    replayingPanesRef: controller.replayingPanesRef,
    isActiveRef: controller.isActiveRef,
    isVisibleRef: controller.isVisibleRef,
    onPtyExitRef: controller.onPtyExitRef,
    onAgentExitedRef: controller.onAgentExitedRef,
    onPtyErrorRef: controller.onPtyErrorRef,
    onPtyErrorClearedRef: controller.onPtyErrorClearedRef,
    onPaneProcessDied: controller.handlePaneProcessDied,
    onPtyRecoveryStateRef: controller.onPtyRecoveryStateRef,
    clearTabPtyId: controller.clearTabPtyId,
    consumeSuppressedPtyExit,
    isPtyShutdownPending,
    updateTabTitle: controller.updateTabTitle,
    setRuntimePaneTitle: controller.setRuntimePaneTitle,
    clearRuntimePaneTitle: controller.clearRuntimePaneTitle,
    updateTabPtyId: controller.updateTabPtyId,
    markTerminalBell: controller.markTerminalBell,
    onShowSessionRestoredBanner: controller.showRestoredSessionBanner,
    dispatchNotification: controller.dispatchNotification,
    setCacheTimerStartedAt: controller.setCacheTimerStartedAt,
    syncPanePtyLayoutBinding: controller.syncPanePtyLayoutBinding,
    syncPanePtyLayoutBindingForLeaf: controller.syncPanePtyLayoutBindingForLeaf,
    clearExitedPanePtyLayoutBinding: controller.clearExitedPanePtyLayoutBinding,
    clearExitedPanePtyLayoutBindingForLeaf: controller.clearExitedPanePtyLayoutBindingForLeaf,
    onStartupBound: controller.settleTabStartupCommand,
    refreshMobileOverlays: controller.refreshMobileOverlays,
    setTabPaneExpanded: controller.setTabPaneExpanded,
    setTabCanExpandPane: controller.setTabCanExpandPane,
    setExpandedPane: controller.setExpandedPane,
    syncExpandedLayout: controller.syncExpandedLayout,
    restructureWhileUnzoomed: controller.restructureWhileUnzoomed,
    persistLayoutSnapshot: controller.persistLayoutSnapshot,
    showPaneTitle: controller.showPaneTitle,
    setPaneTitles: controller.setPaneTitles,
    paneTitlesRef: controller.paneTitlesRef,
    setRenamingPaneId: controller.setRenamingPaneId,
    setPaneCount: controller.setPaneCount,
    setPaneLayoutRevision: controller.setPaneLayoutRevision,
    beginExternalPaneDrag: controller.beginExternalPaneDrag,
    detachPaneToNewTab: controller.detachPaneToNewTab
  })
  return { terminalMountPhase: mount.phase, terminalManager: mount.manager }
}

export type TerminalPaneMountedController = TerminalPaneCloseController &
  ReturnType<typeof useTerminalPaneLifecycleStage>
