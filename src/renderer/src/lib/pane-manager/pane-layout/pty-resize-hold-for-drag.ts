import { SYNC_FIT_PANES_EVENT } from '@/constants/terminal'
import { holdPtyResizesForPaneSubtrees } from './pane-pty-resize-hold'

export function holdPtyResizesForPanelDrag(): () => void {
  // Terminal overlays can live outside the panel being dragged.
  const hold = holdPtyResizesForPaneSubtrees([document.body])
  return () => {
    // Fit before releasing so the PTY gets the final grid instead of the last drag frame.
    window.dispatchEvent(new Event(SYNC_FIT_PANES_EVENT))
    hold.flush()
  }
}
