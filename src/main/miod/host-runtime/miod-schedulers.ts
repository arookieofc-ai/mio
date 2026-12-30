import type { Store } from '../../persistence/loading-store/store'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import { startWorkspaceCleanupRunner } from '../../workspaces/cleanup/workspace-cleanup-runner-startup'
import { getWorkspaceCleanupRunner } from '../../workspaces/cleanup/workspace-cleanup-runner-registry'
import { miodAutomationsKeepHostBusy, startMiodAutomations } from './miod-automations'
import type { MiodUsageClients } from './miod-usage-service'
import {
  agentCliAutoUpdateService,
  disposeAgentCliAutoUpdate
} from '../../runtime/construction/runtime-agent-cli-auto-update'
import type { BackendServiceCleanup } from '../../backend/service-composition'

/** The host's own background jobs: automation schedules and workspace cleanup rules. */
export function startMiodSchedulers(
  runtime: MioRuntimeService,
  store: Store,
  usage: MiodUsageClients,
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): void {
  startMiodAutomations(runtime, store, usage, registerCleanup)
  const cleanupRunner = startWorkspaceCleanupRunner(runtime, store)
  registerCleanup(() => cleanupRunner?.stop())
  void agentCliAutoUpdateService(runtime)
    .activate()
    .catch((error) => console.warn('[agent-cli-update] Startup failed', error))
  registerCleanup(() => disposeAgentCliAutoUpdate(runtime))
  void store.gcStaleWorktreeMeta().catch((error) => {
    console.warn('[worktrees] Failed to collect stale worktree metadata:', error)
  })
}

/** A cleanup run mid-removal must finish before idle exit, like a pending automation run. */
export function miodSchedulersKeepHostBusy(runtime: MioRuntimeService, store: Store): boolean {
  return (
    agentCliAutoUpdateService(runtime).loaded?.installing() === true ||
    miodAutomationsKeepHostBusy(store) ||
    getWorkspaceCleanupRunner(runtime)?.isRunning() === true
  )
}
