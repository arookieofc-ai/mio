import { useWebClientTerminalResize } from '../viewport/use-web-client-terminal-resize'
import { useRegularTerminalInputFocus } from '../input/focus/use-regular-terminal-input-focus'
import { useTerminalFontZoom } from '../appearance/useTerminalFontZoom'
import { useTerminalKeyboardShortcuts } from '../input/keyboard/terminal-keyboard-hook'
import { useTerminalPaneGlobalEffects } from '../viewport/visibility/use-terminal-pane-global-effects'
import type { TerminalPaneMountedController } from '../mounting/use-terminal-pane-lifecycle-stage'

export function useTerminalPaneGlobalListeners(controller: TerminalPaneMountedController): void {
  const {
    containerRef,
    cwd,
    isActive,
    managerRef,
    terminalManager,
    panePtyBindingsRef,
    paneTransportsRef,
    shouldMeasureHiddenStartup,
    tabId,
    toggleExpandPane,
    worktreeId
  } = controller

  useTerminalFontZoom(controller)
  useTerminalKeyboardShortcuts({
    tabId,
    worktreeId,
    isActive: isActive && Boolean(terminalManager),
    keyboardScopeRef: containerRef,
    managerRef,
    paneTransportsRef,
    panePtyBindingsRef,
    paneCwdRef: controller.paneCwdRef,
    fallbackCwd: cwd ?? '',
    expandedPaneIdRef: controller.expandedPaneIdRef,
    setExpandedPane: controller.setExpandedPane,
    restoreExpandedLayout: controller.restoreExpandedLayout,
    refreshPaneSizes: controller.refreshPaneSizes,
    persistLayoutSnapshot: controller.persistLayoutSnapshot,
    toggleExpandPane,
    setSearchOpen: controller.setSearchOpen,
    focusSearchInput: controller.focusSearchInput,
    onSearchSelectedText: controller.handleSearchSelectedText,
    onRequestClosePane: controller.handleRequestClosePane,
    onClearPaneScrollback: controller.clearPaneScrollback,
    onSetTitle: controller.handleStartRename,
    onClearPaneTitle: controller.handleClearPaneTitleShortcut,
    searchOpenRef: controller.searchOpenRef,
    searchStateRef: controller.searchStateRef,
    macOptionAsAltRef: controller.macOptionAsAltRef,
    paneKittyKeyboardModesRef: controller.paneKittyKeyboardModesRef,
    keybindings: controller.keybindings,
    terminalShortcutPolicy: controller.settings?.terminalShortcutPolicy ?? 'mio-first'
  })
  useTerminalPaneGlobalEffects({
    terminalManager,
    tabId,
    worktreeId,
    cwd,
    isActive,
    isVisible: controller.isVisible,
    isChatViewMode: controller.effectiveChatViewMode,
    isWorktreeActive: controller.isWorktreeActive,
    isSyncFitEnabled: controller.isRendererVisible || shouldMeasureHiddenStartup,
    warmRendererWhileHidden: controller.warmRendererWhileHidden === true,
    paneCount: controller.paneCount,
    managerRef,
    containerRef,
    paneTransportsRef,
    panePtyBindingsRef,
    isActiveRef: controller.isActiveRef,
    isVisibleRef: controller.isVisibleRef,
    toggleExpandPane
  })

  useWebClientTerminalResize(controller)

  useRegularTerminalInputFocus(controller)
}
