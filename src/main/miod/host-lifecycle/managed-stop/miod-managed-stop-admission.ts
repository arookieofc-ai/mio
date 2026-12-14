import type { MiodManagedStopRequest } from '../../../../shared/remote-runtime/miod-lifecycle/miod-stop-request'
import { persistMiodDaemonRetirementRecord } from './miod-completed-stop-receipt'
import type { MiodDaemonRetirement } from '../../daemon/miod-daemon-retirement'
import { holdMiodTerminalAdmissionUntilExit } from './miod-stop-terminal-admission'

let stopMiodAutomationScheduler = (): void => {}

export function bindMiodStopAutomationScheduler(stop: () => void): void {
  stopMiodAutomationScheduler = stop
}

// Keep daemon imports lazy so entry loading cannot initialize native code.
async function retireLazily(): Promise<MiodDaemonRetirement> {
  const { retireMiodDaemonIfIdle } = await import('../../daemon/miod-daemon-retirement')
  return retireMiodDaemonIfIdle()
}

/** Record managed-stop outcomes without vetoing the stop. */
export async function prepareMiodManagedStop(
  request: MiodManagedStopRequest,
  retire: () => Promise<MiodDaemonRetirement> = retireLazily,
  stopAutomations: () => void = stopMiodAutomationScheduler,
  holdTerminalAdmission: () => void = holdMiodTerminalAdmissionUntilExit
): Promise<void> {
  // Fence spawns before potentially slow daemon retirement.
  holdTerminalAdmission()
  // Stop dispatch before census so new runs cannot race shutdown.
  stopAutomations()
  if (!request.retireIdleDaemon) {
    return
  }
  const outcome = await retire().catch((error: unknown): MiodDaemonRetirement => ({
    retirement: 'unverifiable',
    liveSessions: null,
    reason: `Retirement failed: ${error instanceof Error ? error.message : String(error)}`
  }))
  try {
    persistMiodDaemonRetirementRecord(request, outcome)
  } catch (error) {
    // Missing retirement records remain unverifiable to the completion reader.
    console.error('[miod] could not record daemon retirement:', error)
  }
}
