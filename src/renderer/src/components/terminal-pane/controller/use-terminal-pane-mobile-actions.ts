import { useMobileTerminalFitActions } from '../viewport/use-mobile-terminal-fit-actions'
import { useTerminalPrimarySelectionActions } from '../input/selection/use-terminal-primary-selection-actions'
import { useTerminalPaneHeaderActions } from '../titles/use-terminal-pane-header-actions'
import type { TerminalPaneContextController } from './use-terminal-pane-context-actions'

export function useTerminalPaneMobileActions(controller: TerminalPaneContextController) {
  const fit = useMobileTerminalFitActions(controller)
  const selection = useTerminalPrimarySelectionActions(controller)
  const header = useTerminalPaneHeaderActions(controller)
  return { ...fit, ...selection, ...header }
}

export type TerminalPaneMobileController = TerminalPaneContextController &
  ReturnType<typeof useTerminalPaneMobileActions>
