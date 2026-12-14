import type { Store } from '../../persistence/loading-store/store'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import { createRuntimeAutomationService } from '../../automations/runtime-automation-service'
import type { MiodUsageClients } from './miod-usage-service'
import { isFinalAutomationRunStatus } from '../../../shared/automations/history/automation-run'
import { bindMiodStopAutomationScheduler } from '../host-lifecycle/managed-stop/miod-managed-stop-admission'

type AutomationStore = Pick<Store, 'listAutomations' | 'listAutomationRuns'>

export function startMiodAutomations(
  runtime: MioRuntimeService,
  store: Store,
  usage: MiodUsageClients,
  registerCleanup: (cleanup: () => void) => void
): void {
  const service = createRuntimeAutomationService({
    store,
    runtime,
    ...usage,
    allowRemoteHostScheduling: true
  })
  const stop = () => service.stop()
  bindMiodStopAutomationScheduler(stop)
  // Stop before final profile flush so runs cannot persist afterward.
  registerCleanup(stop)
  service.start()
}

/** Pending schedules/runs must keep the host alive. */
export function miodAutomationsKeepHostBusy(store: AutomationStore): boolean {
  return (
    store.listAutomations().some((automation) => automation.enabled) ||
    store.listAutomationRuns().some((run) => !isFinalAutomationRunStatus(run.status))
  )
}
