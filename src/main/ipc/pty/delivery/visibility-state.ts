export const SYNTHETIC_KILL_EXIT_DUPLICATE_WINDOW_MS = 30_000
export const PRODUCER_FLOW_CONTROL_ENABLED = true
// Mobile needs PTY geometry before a renderer snapshot exists.
export const ptySizes = new Map<string, { cols: number; rows: number }>()
export const activeRendererPtys = new Set<string>()
export const visibleRendererPtys = new Set<string>()
// When each visible PTY last became visible; a reply in flight across a reveal answered a query this view never saw.
export const visibleRendererPtySince = new Map<string, number>()
export const rendererVisibilityKnownPtys = new Set<string>()

export function isRendererViewShowingPty(id: string): boolean {
  return visibleRendererPtys.has(id)
}

// Keep null-initialized wrapper bridges to avoid Rolldown no-op folding (STA-5661; see debug.ts).
let invalidatePendingPtyDrainPriorityImpl: ((id?: string, schedule?: boolean) => void) | null = null
let invalidatePendingPtyDrainPolicyImpl: ((id?: string, schedule?: boolean) => void) | null = null

export function invalidatePendingPtyDrainPriority(id?: string, schedule?: boolean): void {
  invalidatePendingPtyDrainPriorityImpl?.(id, schedule)
}

export function invalidatePendingPtyDrainPolicy(id?: string, schedule?: boolean): void {
  invalidatePendingPtyDrainPolicyImpl?.(id, schedule)
}
export const KEEP_HISTORY_STOP_SETTLE_MS = 1_000
export const KEEP_HISTORY_STOP_POLL_MS = 100

export function setInvalidatePendingPtyDrainPriority(
  fn: (id?: string, schedule?: boolean) => void
): void {
  invalidatePendingPtyDrainPriorityImpl = fn
}

export function setInvalidatePendingPtyDrainPolicy(
  fn: (id?: string, schedule?: boolean) => void
): void {
  invalidatePendingPtyDrainPolicyImpl = fn
}
