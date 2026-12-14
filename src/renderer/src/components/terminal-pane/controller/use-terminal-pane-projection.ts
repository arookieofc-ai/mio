import { resolveTerminalPaneAppearance } from '../appearance/resolve-terminal-pane-appearance'
import { useSshReconnectErrorOwnership } from '../errors/use-ssh-reconnect-error-ownership'
import { useTerminalPaneChatProjection } from '../chat/use-terminal-pane-chat-projection'

import { agentLaunchPaneOutcomeForLeaf } from '../launch-outcome/agent-launch-pane-notice-text'
import { terminalErrorForPane } from '../errors/terminal-error-accumulation'

import type { TerminalPaneMobileController } from './use-terminal-pane-mobile-actions'

export function useTerminalPaneProjection(controller: TerminalPaneMobileController) {
  const {
    contextMenu,
    isActive,
    isVisible,
    terminalManager,
    paneTitles,
    paneTransportsRef,
    setTerminalError,
    setTerminalErrorsByPaneId,
    settings,
    shouldMeasureHiddenStartup,
    sshReconnectOwnsTerminalErrors,
    systemPrefersDark,
    terminalError,
    terminalErrorsByPaneId,
    terminalTab
  } = controller

  const {
    effectiveAppearance,
    terminalBackground,
    titleUsesLightSurface,
    paneTitleBackground,
    terminalContentVisible,
    hiddenStartupStyle,
    terminalContainerStyle
  } = resolveTerminalPaneAppearance({
    isVisible,
    settings,
    shouldMeasureHiddenStartup,
    systemPrefersDark
  })
  const activePane = terminalManager?.getActivePane()
  const managedPanes = terminalManager?.getPanes() ?? []
  const activePaneRuntimeEnvironmentId = activePane
    ? (paneTransportsRef.current.get(activePane.id)?.getRuntimeEnvironmentId?.() ?? null)
    : undefined
  const showSshReconnectOverlay = isActive && isVisible && sshReconnectOwnsTerminalErrors

  useSshReconnectErrorOwnership({
    setTerminalError,
    setTerminalErrorsByPaneId,
    sshReconnectOwnsTerminalErrors
  })
  const visibleTerminalError = terminalErrorForPane(
    terminalError,
    terminalErrorsByPaneId,
    activePane?.id ?? null
  )
  const visibleLaunchRefusal = agentLaunchPaneOutcomeForLeaf(terminalTab, activePane?.leafId)
  const menuPaneHasCustomTitle =
    contextMenu.menuPaneId !== null && Boolean(paneTitles[contextMenu.menuPaneId])

  const {
    menuAgentSessionId,
    menuAgentIdAvailable,
    chatLeafStillMounted,
    chatPane,
    chatPanePtyId,
    chatPaneResolvedAgent,
    chatPaneLaunchAgent,
    chatPaneOwnsTabWideLaunchDraft,
    activePaneIsChatLeaf,
    activeAgentId,
    resolveAgentForLeaf,
    activePaneCanContinueInNewSession,
    contextMenuCanContinueInNewSession,
    activePaneCanResumeInChat,
    contextMenuCanToggleChat,
    contextMenuIsChatView,
    handleContextMenuToggleNativeChat,
    contextMenuCanResumeInChat,
    handleContextMenuResumeInChat
  } = useTerminalPaneChatProjection(controller, activePane, managedPanes)
  return {
    effectiveAppearance,
    terminalBackground,
    titleUsesLightSurface,
    paneTitleBackground,
    terminalContentVisible,
    hiddenStartupStyle,
    terminalContainerStyle,
    activePane,
    activePaneRuntimeEnvironmentId,
    managedPanes,
    showSshReconnectOverlay,
    visibleLaunchRefusal,
    visibleTerminalError,
    menuPaneHasCustomTitle,
    menuAgentIds: { sessionId: menuAgentSessionId, agentIdAvailable: menuAgentIdAvailable },
    chatLeafStillMounted,
    chatPane,
    chatPanePtyId,
    chatPaneResolvedAgent,
    chatPaneLaunchAgent,
    chatPaneOwnsTabWideLaunchDraft,
    activePaneIsChatLeaf,
    activeAgentId,
    resolveAgentForLeaf,
    activePaneCanContinueInNewSession,
    contextMenuCanContinueInNewSession,
    activePaneCanResumeInChat,
    contextMenuCanToggleChat,
    contextMenuIsChatView,
    handleContextMenuToggleNativeChat,
    contextMenuCanResumeInChat,
    handleContextMenuResumeInChat
  }
}
