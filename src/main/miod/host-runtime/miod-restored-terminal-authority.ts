import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../shared/workspace-layout/layout-owner-switch'
import type { getLocalPtyProvider } from '../../ipc/pty/provider/registry'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { MiodFeatureReadiness } from '../../runtime/rpc/startup/miod-readiness'
import { placeUnshownLiveTerminalsBestEffort } from '../../runtime/terminal/adoption/unshown-live-terminal-placement'
import type { createMiodStartupTiming } from '../diagnostics/miod-startup-timing'

/** Restored orchestration authority, the legacy terminal reconcile and unshown placement, in order. */
export async function restoreMiodTerminalAuthority(
  runtime: MioRuntimeService,
  timed: ReturnType<typeof createMiodStartupTiming>['time'],
  readiness: MiodFeatureReadiness,
  localProvider: typeof getLocalPtyProvider
): Promise<void> {
  await timed('orchestration', () => runtime.refreshRestoredOrchestrationAuthority())
  readiness.open('orchestration')
  // Terminal inventory stays on the critical path: no latch, every client needs it at connect.
  await timed('reconcile-terminals', () => runtime.reconcileLegacyWorkerTerminals())
  // Off the critical path: it waits for chat continuations and reports what they left.
  void runtime.reportWorkerStopsAcrossRestartOnce()
  if (MIO_LAYOUT_OWNER_IS_MAIN) {
    await placeUnshownLiveTerminalsBestEffort(runtime)
  }
  readiness.open('unshownPlacement')
  runtime.agentTransitions.seedRestoredRows()
  void runtime.sidebarFacts?.reconcileSortStampTiers(localProvider())
}
