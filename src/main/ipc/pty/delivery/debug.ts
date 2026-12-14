import { getPtyPower } from '../pty-host-bindings'
import {
  type PtyRendererDeliveryDebugSnapshot,
  emptyPtyRendererDeliveryDebugSnapshot,
  createPtyDeliveryBreadcrumbRing
} from '../../../../shared/terminal/pty/diagnostics/pty-delivery-diagnostics'

export type { PtyRendererDeliveryDebugSnapshot } from '../../../../shared/terminal/pty/diagnostics/pty-delivery-diagnostics'

// Lifecycle-reset and registration code both write delivery breadcrumbs.
export const mainDeliveryBreadcrumbs = createPtyDeliveryBreadcrumbRing()
export let lastPowerSuspendAtMs: number | null = null
export let lastPowerResumeAtMs: number | null = null
let powerSignalBreadcrumbsInstalled = false

// Suspend/resume timestamps correlate freeze reports with display wake.
export function installPowerSignalBreadcrumbs(): void {
  if (powerSignalBreadcrumbsInstalled) {
    return
  }
  powerSignalBreadcrumbsInstalled = true
  const powerMonitor = getPtyPower()
  powerMonitor.on('suspend', () => {
    lastPowerSuspendAtMs = Date.now()
    mainDeliveryBreadcrumbs.record('power-suspend')
  })
  powerMonitor.on('resume', () => {
    lastPowerResumeAtMs = Date.now()
    mainDeliveryBreadcrumbs.record('power-resume')
  })
}

export const EMPTY_PTY_RENDERER_DELIVERY_DEBUG_SNAPSHOT = emptyPtyRendererDeliveryDebugSnapshot()

// Use null-initialized wrapper bridges: Rolldown can fold exported no-op functions and discard later replacements (STA-5661).
let readPtyRendererDeliveryDebugSnapshotImpl: (() => PtyRendererDeliveryDebugSnapshot) | null = null
let resetPtyRendererDeliveryDebugSnapshotImpl: (() => void) | null = null
// Module-scope lifecycle reset must reach registration-owned delivery accounting.
let resetRendererDeliveryAccountingForLifecycleResetImpl: (() => void) | null = null
// Re-registration must cancel the outgoing closure's readiness watchdog.
let clearRendererDispatcherReadyWatchdogImpl: (() => void) | null = null

export function readPtyRendererDeliveryDebugSnapshot(): PtyRendererDeliveryDebugSnapshot {
  return (
    readPtyRendererDeliveryDebugSnapshotImpl?.() ?? {
      ...EMPTY_PTY_RENDERER_DELIVERY_DEBUG_SNAPSHOT
    }
  )
}

export function resetPtyRendererDeliveryDebugSnapshot(): void {
  resetPtyRendererDeliveryDebugSnapshotImpl?.()
}

export function resetRendererDeliveryAccountingForLifecycleReset(): void {
  resetRendererDeliveryAccountingForLifecycleResetImpl?.()
}

export function clearRendererDispatcherReadyWatchdog(): void {
  clearRendererDispatcherReadyWatchdogImpl?.()
}

export function setReadPtyRendererDeliveryDebugSnapshot(
  fn: () => PtyRendererDeliveryDebugSnapshot
): void {
  readPtyRendererDeliveryDebugSnapshotImpl = fn
}

export function setResetPtyRendererDeliveryDebugSnapshot(fn: () => void): void {
  resetPtyRendererDeliveryDebugSnapshotImpl = fn
}

export function setResetRendererDeliveryAccountingForLifecycleReset(fn: () => void): void {
  resetRendererDeliveryAccountingForLifecycleResetImpl = fn
}

export function setClearRendererDispatcherReadyWatchdog(fn: () => void): void {
  clearRendererDispatcherReadyWatchdogImpl = fn
}

export function getPtyRendererDeliveryDebugSnapshot(): PtyRendererDeliveryDebugSnapshot {
  return readPtyRendererDeliveryDebugSnapshot()
}

export function resetPtyRendererDeliveryDebug(): void {
  resetPtyRendererDeliveryDebugSnapshot()
}
