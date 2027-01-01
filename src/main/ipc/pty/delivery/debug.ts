import { createPtyDeliveryBreadcrumbRing } from '../../../../shared/terminal/pty/diagnostics/pty-delivery-diagnostics'

export type { PtyRendererDeliveryDebugSnapshot } from '../../../../shared/terminal/pty/diagnostics/pty-delivery-diagnostics'

// Lifecycle-reset and registration code both write delivery breadcrumbs.
export const mainDeliveryBreadcrumbs = createPtyDeliveryBreadcrumbRing()

// Null-initialized bridges prevent Rolldown from folding no-op callbacks before registration (STA-5661).
// Module-scope lifecycle reset must reach registration-owned delivery accounting.
let resetRendererDeliveryAccountingForLifecycleResetImpl: (() => void) | null = null
// Re-registration must cancel the outgoing closure's readiness watchdog.
let clearRendererDispatcherReadyWatchdogImpl: (() => void) | null = null

export function resetRendererDeliveryAccountingForLifecycleReset(): void {
  resetRendererDeliveryAccountingForLifecycleResetImpl?.()
}

export function clearRendererDispatcherReadyWatchdog(): void {
  clearRendererDispatcherReadyWatchdogImpl?.()
}

export function setResetRendererDeliveryAccountingForLifecycleReset(fn: () => void): void {
  resetRendererDeliveryAccountingForLifecycleResetImpl = fn
}

export function setClearRendererDispatcherReadyWatchdog(fn: () => void): void {
  clearRendererDispatcherReadyWatchdogImpl = fn
}
