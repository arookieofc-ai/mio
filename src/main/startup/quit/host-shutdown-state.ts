// Set synchronously once the host commits to shutting down (Electron will-quit, miod shutdown admission).
let hostShuttingDown = false
// Reversible quit fence held during vetoable before-quit until quit commits or aborts.
let hostQuitPending = false

export function markHostShuttingDown(): void {
  hostShuttingDown = true
}

export function isHostShuttingDown(): boolean {
  return hostShuttingDown
}

export function markHostQuitPending(): void {
  hostQuitPending = true
}

export function clearHostQuitPending(): void {
  hostQuitPending = false
}

export function isHostQuitPending(): boolean {
  return hostQuitPending
}
