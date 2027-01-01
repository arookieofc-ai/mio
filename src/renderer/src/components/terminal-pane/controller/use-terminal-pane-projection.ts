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
    sshReconnectOwnsTerminalErrors,
    terminalError,
    terminalErrorsByPaneId,
    terminalTab
  } = controller

  const appearance = resolveTerminalPaneAppearance(controller)
  const activePane = terminalManager?.getActivePane()
  const managedPanes = terminalManager?.getPanes() ?? []
  const activePaneRuntimeEnvironmentId = activePane
    ? (paneTransportsRef.current.get(activePane.id)?.getRuntimeEnvironmentId?.() ?? null)
    : undefined
  const showSshReconnectOverlay = isActive && isVisible && sshReconnectOwnsTerminalErrors

  useSshReconnectErrorOwnership(controller)
  const visibleTerminalError = terminalErrorForPane(
    terminalError,
    terminalErrorsByPaneId,
    activePane?.id ?? null
  )
  const visibleLaunchRefusal = agentLaunchPaneOutcomeForLeaf(terminalTab, activePane?.leafId)
  const menuPaneHasCustomTitle =
    contextMenu.menuPaneId !== null && Boolean(paneTitles[contextMenu.menuPaneId])

  const { menuAgentSessionId, menuAgentIdAvailable, ...chat } = useTerminalPaneChatProjection(
    controller,
    activePane,
    managedPanes
  )
  return {
    ...appearance,
    activePane,
    activePaneRuntimeEnvironmentId,
    managedPanes,
    showSshReconnectOverlay,
    visibleLaunchRefusal,
    visibleTerminalError,
    menuPaneHasCustomTitle,
    menuAgentIds: { sessionId: menuAgentSessionId, agentIdAvailable: menuAgentIdAvailable },
    ...chat
  }
}
