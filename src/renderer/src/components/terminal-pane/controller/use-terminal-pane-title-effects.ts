import { useTerminalPaneAttention } from '../titles/use-terminal-pane-attention'
import { useRestoredBannerTitleSpace } from '../session-restore/use-restored-banner-title-space'
import { usePaneTitleOverlayGeometry } from '../titles/use-pane-title-overlay-geometry'
import { useRestoredBannerPanePruning } from '../session-restore/use-restored-banner-pane-pruning'
import { useTerminalShutdownBufferCapture } from '../snapshots/use-terminal-shutdown-buffer-capture'
import { usePaneTitleRenameBlurIntent } from '../titles/use-pane-title-rename-blur-intent'
import type { TerminalPaneMountedController } from '../mounting/use-terminal-pane-lifecycle-stage'

export function useTerminalPaneTitleEffects(controller: TerminalPaneMountedController): void {
  useTerminalPaneAttention(controller)
  useRestoredBannerTitleSpace(controller)
  usePaneTitleOverlayGeometry(controller)
  useRestoredBannerPanePruning(controller)
  useTerminalShutdownBufferCapture(controller)
  usePaneTitleRenameBlurIntent(controller)
}
