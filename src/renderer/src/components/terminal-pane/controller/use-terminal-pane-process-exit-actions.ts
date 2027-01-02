import { usePaneAccountRestartStartup } from '../account-restart/use-pane-account-restart-startup'
import { usePaneProcessRestart } from '../process-exit/use-pane-process-restart'
import { useExitedPaneActions } from '../process-exit/use-exited-pane-actions'
import { useSavedPanePtyBindings } from '../layout/ownership/use-saved-pane-pty-bindings'
import { useReadyPaneAccountRestarts } from '../account-restart/use-ready-pane-account-restarts'

import type { TerminalPaneCloseController } from '../layout/close/use-terminal-pane-close-actions'

export function useTerminalPaneProcessExitActions(controller: TerminalPaneCloseController) {
  const { buildAccountRestartStartup } = usePaneAccountRestartStartup(controller)

  const { handleRestartPane } = usePaneProcessRestart(controller)

  const { handleRestartExitedPane, handleCloseExitedPane } = useExitedPaneActions({
    executeClosePane: controller.executeClosePane,
    setPaneProcessExitsByPaneId: controller.setPaneProcessExitsByPaneId,
    handleRestartPane
  })

  const { panePtyLayoutBindings } = useSavedPanePtyBindings(controller)

  useReadyPaneAccountRestarts({
    consumePendingPaneAccountRestart: controller.consumePendingPaneAccountRestart,
    managerRef: controller.managerRef,
    paneTransportsRef: controller.paneTransportsRef,
    tabId: controller.tabId,
    buildAccountRestartStartup,
    handleRestartPane,
    panePtyLayoutBindings
  })

  return { handleRestartExitedPane, handleCloseExitedPane }
}
