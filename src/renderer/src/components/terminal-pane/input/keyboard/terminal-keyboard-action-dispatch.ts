import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import type { KeyboardHandlersDeps } from './terminal-keyboard-dependencies'
import { copyTerminalSelection } from '../../clipboard/terminal-selection-copy'
import { copyTerminalPaneAgentSessionId } from '../../clipboard/terminal-pane-menu-copy-actions'
import { splitTerminalPaneWithInheritedCwd } from '../../layout/split/terminal-pane-split-with-inherited-cwd'
import {
  markTerminalFollowOutput,
  markTerminalPinnedViewport,
  syncTerminalScrollIntentFromViewport
} from '@/lib/pane-manager/terminal-scroll/terminal-scroll-intent'
import type { resolveTerminalShortcutAction as resolveTerminalKeyboardShortcutAction } from './terminal-shortcut-policy'
import { equalizeTerminalPanes } from '../../layout/ownership/terminal-pane-layout-owner-commands'

type TerminalShortcutAction = NonNullable<ReturnType<typeof resolveTerminalKeyboardShortcutAction>>

type ActionDispatchContext = Pick<
  KeyboardHandlersDeps,
  | 'tabId'
  | 'worktreeId'
  | 'fallbackCwd'
  | 'expandedPaneIdRef'
  | 'setExpandedPane'
  | 'restoreExpandedLayout'
  | 'refreshPaneSizes'
  | 'persistLayoutSnapshot'
  | 'toggleExpandPane'
  | 'setSearchOpen'
  | 'focusSearchInput'
  | 'searchOpenRef'
  | 'onRequestClosePane'
  | 'onClearPaneScrollback'
  | 'onSetTitle'
  | 'onClearPaneTitle'
  | 'paneTransportsRef'
  | 'paneCwdRef'
  | 'managerRef'
> & {
  getKeyboardSplitTelemetrySource: () => 'contextual_tour' | 'keyboard'
}

export function dispatchTerminalShortcutAction(
  action: TerminalShortcutAction,
  event: KeyboardEvent,
  manager: PaneManager,
  context: ActionDispatchContext,
  armNativeOnlyShortcut: (event: KeyboardEvent) => void
): void {
  const {
    tabId,
    worktreeId,
    fallbackCwd,
    expandedPaneIdRef,
    setExpandedPane,
    restoreExpandedLayout,
    refreshPaneSizes,
    persistLayoutSnapshot,
    toggleExpandPane,
    setSearchOpen,
    focusSearchInput,
    searchOpenRef,
    onRequestClosePane,
    onClearPaneScrollback,
    onSetTitle,
    onClearPaneTitle,
    paneTransportsRef,
    paneCwdRef,
    managerRef,
    getKeyboardSplitTelemetrySource
  } = context

  if (action.type === 'selectAll') {
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (!pane) {
      return
    }
    if (!event.repeat) {
      armNativeOnlyShortcut(event)
      pane.terminal.selectAll()
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    return
  }
  if (action.type === 'copySelection') {
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (!pane || !pane.terminal.getSelection()) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) {
      armNativeOnlyShortcut(event)
      void copyTerminalSelection({
        terminal: pane.terminal,
        writeClipboardText: window.api.ui.writeTerminalClipboardText
      }).catch(() => {})
    }
    return
  }
  if (action.type === 'copySessionId') {
    // Consume held repeats too so a user-chosen chord never leaks into the agent's input.
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) {
      armNativeOnlyShortcut(event)
      void copyTerminalPaneAgentSessionId(manager.getActivePane() ?? manager.getPanes()[0], tabId)
    }
    return
  }
  if (event.repeat) {
    return
  }
  if (action.type === 'toggleSearch') {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (searchOpenRef.current) {
      focusSearchInput()
    } else {
      setSearchOpen(true)
    }
    return
  }
  if (action.type === 'clearActivePane') {
    event.preventDefault()
    event.stopImmediatePropagation()
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (pane) {
      onClearPaneScrollback(pane)
    }
    return
  }
  if (action.type === 'scrollViewport') {
    event.preventDefault()
    event.stopImmediatePropagation()
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (!pane) {
      return
    }
    if (action.position === 'top') {
      markTerminalPinnedViewport(pane.terminal)
      pane.terminal.scrollToLine(0)
    } else {
      markTerminalFollowOutput(pane.terminal)
      pane.terminal.scrollToBottom()
    }
    syncTerminalScrollIntentFromViewport(pane.terminal)
    return
  }
  if (action.type === 'focusPane') {
    const panes = manager.getPanes()
    if (panes.length < 2) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    const activeId = manager.getActivePane()?.id ?? panes[0].id
    const currentIdx = panes.findIndex((pane) => pane.id === activeId)
    if (currentIdx === -1) {
      return
    }
    const dir = action.direction === 'next' ? 1 : -1
    const target = panes[(currentIdx + dir + panes.length) % panes.length]
    if (expandedPaneIdRef.current !== null && expandedPaneIdRef.current !== target.id) {
      toggleExpandPane(target.id, { focus: false })
    }
    manager.setActivePane(target.id, {
      focus: true,
      interaction: 'user'
    })
    return
  }
  if (action.type === 'equalizePaneSizes') {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (expandedPaneIdRef.current !== null) {
      return
    }
    equalizeTerminalPanes({ worktreeId, tabId, getManager: () => managerRef.current }, (current) =>
      (current.getActivePane() ?? current.getPanes()[0])?.terminal.focus()
    )
    return
  }
  if (action.type === 'toggleExpandActivePane') {
    const panes = manager.getPanes()
    if (panes.length < 2) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    toggleExpandPane((manager.getActivePane() ?? panes[0]).id)
    return
  }
  if (action.type === 'setTitle') {
    event.preventDefault()
    event.stopImmediatePropagation()
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (pane) {
      onSetTitle(pane.id)
    }
    return
  }
  if (action.type === 'clearPaneTitle') {
    event.preventDefault()
    event.stopImmediatePropagation()
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (pane) {
      onClearPaneTitle(pane.id)
    }
    return
  }
  if (action.type === 'closeActivePane') {
    event.preventDefault()
    event.stopImmediatePropagation()
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (pane) {
      onRequestClosePane(pane.id)
    }
    return
  }
  if (action.type === 'splitActivePane') {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (expandedPaneIdRef.current !== null) {
      setExpandedPane(null)
      restoreExpandedLayout()
      refreshPaneSizes(true)
      persistLayoutSnapshot()
    }
    const pane = manager.getActivePane() ?? manager.getPanes()[0]
    if (!pane) {
      return
    }
    splitTerminalPaneWithInheritedCwd({
      worktreeId,
      tabId,
      manager,
      getManager: () => managerRef.current,
      paneTransports: paneTransportsRef.current,
      paneCwdMap: paneCwdRef.current,
      fallbackCwd,
      pane,
      direction: action.direction,
      source: getKeyboardSplitTelemetrySource()
    })
  }
}
