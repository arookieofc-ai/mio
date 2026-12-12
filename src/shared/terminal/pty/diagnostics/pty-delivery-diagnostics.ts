/** Shared renderer/main breadcrumbs and per-PTY delivery state let one freeze report attribute stalls without additional logs. */

export type PtyDeliveryBreadcrumb = {
  atMs: number
  kind: string
  detail?: Record<string, string | number | boolean | null>
  /** Same-kind events within the coalesce window fold into this counter. */
  repeats?: number
}

export type PtyDeliveryBreadcrumbRing = {
  record: (kind: string, detail?: PtyDeliveryBreadcrumb['detail']) => void
  snapshot: () => PtyDeliveryBreadcrumb[]
  reset: () => void
}

const BREADCRUMB_RING_CAPACITY = 100
const BREADCRUMB_COALESCE_MS = 1_000

// Coalesce pathological marker/gate floods to one ring slot/counter per second instead of unbounded memory/GC.
export function createPtyDeliveryBreadcrumbRing(
  capacity = BREADCRUMB_RING_CAPACITY,
  coalesceMs = BREADCRUMB_COALESCE_MS
): PtyDeliveryBreadcrumbRing {
  let entries: PtyDeliveryBreadcrumb[] = []
  return {
    record(kind, detail) {
      const now = Date.now()
      const last = entries.at(-1)
      if (last && last.kind === kind && now - last.atMs < coalesceMs) {
        last.repeats = (last.repeats ?? 1) + 1
        last.atMs = now
        if (detail !== undefined) {
          last.detail = detail
        }
        return
      }
      entries.push(detail === undefined ? { atMs: now, kind } : { atMs: now, kind, detail })
      if (entries.length > capacity) {
        entries = entries.slice(entries.length - capacity)
      }
    },
    snapshot() {
      return entries.map((entry) => ({ ...entry }))
    },
    reset() {
      entries = []
    }
  }
}

// PTY IDs embed worktree paths; retain only the unique @@ suffix to correlate main/renderer without exposing filesystem layout.
export function redactPtyIdForDiagnostics(id: string): string {
  const separatorIdx = id.lastIndexOf('@@')
  if (separatorIdx !== -1) {
    return `…${id.slice(separatorIdx)}`
  }
  return id.length <= 12 ? id : `…${id.slice(-12)}`
}

export type PtyPerPtyDeliveryDiagnostics = {
  id: string
  sentChars: number
  ackedChars: number
  inFlightChars: number
  pendingChars: number
  hidden: boolean
  visible: boolean
  active: boolean
  msSinceLastSend: number | null
  msSinceLastAck: number | null
}

export type PtyMainDeliveryDiagnostics = {
  appVersion: string
  mainUptimeMs: number
  windowFocused: boolean | null
  windowVisible: boolean | null
  windowMinimized: boolean | null
  msSinceLastPowerSuspend: number | null
  msSinceLastPowerResume: number | null
  perPty: PtyPerPtyDeliveryDiagnostics[]
  breadcrumbs: PtyDeliveryBreadcrumb[]
}

export type PtyRendererDeliveryDebugSnapshot = {
  pendingPtyCount: number
  pendingChars: number
  maxPendingCharsByPty: number
  rendererInFlightPtyCount: number
  rendererInFlightChars: number
  maxRendererInFlightCharsByPty: number
  activeRendererPtyCount: number
  flushScheduled: boolean
  peakPendingChars: number
  peakMaxPendingCharsByPty: number
  peakRendererInFlightChars: number
  peakMaxRendererInFlightCharsByPty: number
  ackGatedFlushSkipCount: number
  hiddenDeliveryGatedPtyCount: number
  /** Hidden gating contradicting renderer-visible/active state should remain zero. */
  hiddenDeliveryGatedVisiblePtyCount: number
  hiddenDeliveryGatedActivePtyCount: number
  deliveryInterestPtyCount: number
  hiddenDeliveryDroppedChars: number
  hiddenDeliveryDroppedChunks: number
  pendingDroppedChars: number
  diagnostics: PtyMainDeliveryDiagnostics
  // Cleared debt reveals whether lifecycle reset recovered leaked accounting.
  rendererLifecycleResetCount: number
  lastLifecycleResetClearedChars: number
  // Boot holds precede flush-skip accounting; expose readiness and forced watchdog recovery separately.
  rendererPtyDispatcherReady: boolean
  rendererDispatcherReadyForcedCount: number
}

export const EMPTY_PTY_MAIN_DELIVERY_DIAGNOSTICS: PtyMainDeliveryDiagnostics = {
  appVersion: '',
  mainUptimeMs: 0,
  windowFocused: null,
  windowVisible: null,
  windowMinimized: null,
  msSinceLastPowerSuspend: null,
  msSinceLastPowerResume: null,
  perPty: [],
  breadcrumbs: []
}

export function emptyPtyRendererDeliveryDebugSnapshot(): PtyRendererDeliveryDebugSnapshot {
  return {
    pendingPtyCount: 0,
    pendingChars: 0,
    maxPendingCharsByPty: 0,
    rendererInFlightPtyCount: 0,
    rendererInFlightChars: 0,
    maxRendererInFlightCharsByPty: 0,
    activeRendererPtyCount: 0,
    flushScheduled: false,
    peakPendingChars: 0,
    peakMaxPendingCharsByPty: 0,
    peakRendererInFlightChars: 0,
    peakMaxRendererInFlightCharsByPty: 0,
    ackGatedFlushSkipCount: 0,
    hiddenDeliveryGatedPtyCount: 0,
    hiddenDeliveryGatedVisiblePtyCount: 0,
    hiddenDeliveryGatedActivePtyCount: 0,
    deliveryInterestPtyCount: 0,
    hiddenDeliveryDroppedChars: 0,
    hiddenDeliveryDroppedChunks: 0,
    pendingDroppedChars: 0,
    diagnostics: EMPTY_PTY_MAIN_DELIVERY_DIAGNOSTICS,
    rendererLifecycleResetCount: 0,
    lastLifecycleResetClearedChars: 0,
    rendererPtyDispatcherReady: false,
    rendererDispatcherReadyForcedCount: 0
  }
}
