import { useTerminalLinkActionDismissal } from '../links/use-terminal-link-action-dismissal'
import { useHostTerminalLayoutReconciliation } from '../layout/reconciliation/use-host-terminal-layout-reconciliation'
import { useTerminalPaneActivityIsolation } from '../layout/isolation/use-terminal-pane-activity-isolation'
import { useRef } from 'react'
import { useTerminalPaneProcessExitActions } from './use-terminal-pane-process-exit-actions'
import type { TerminalPaneMountedController } from '../mounting/use-terminal-pane-lifecycle-stage'

export function useTerminalPaneReconciliation(controller: TerminalPaneMountedController) {
  // Retain the last host layout to prove leaf retirement, which may wait for PTY exit.
  const hostLayoutLeafIdsRef = useRef<ReadonlySet<string>>(new Set())

  useTerminalLinkActionDismissal(controller)

  useHostTerminalLayoutReconciliation({
    terminalManager: controller.terminalManager,
    executeClosePane: controller.executeClosePane,
    hostRetiredLeafIdsRef: controller.hostRetiredLeafIdsRef,
    isActive: controller.isActive,
    managerRef: controller.managerRef,
    paneCount: controller.paneCount,
    paneTransportsRef: controller.paneTransportsRef,
    persistLayoutSnapshot: controller.persistLayoutSnapshot,
    ptyRecoveryStatesByPaneId: controller.ptyRecoveryStatesByPaneId,
    restoredLayout: controller.restoredLayout,
    hostLayoutLeafIdsRef
  })

  useTerminalPaneActivityIsolation(controller)

  const processExitActions = useTerminalPaneProcessExitActions(controller)

  return processExitActions
}
