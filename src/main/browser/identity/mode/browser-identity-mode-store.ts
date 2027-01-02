import type {
  BrowserIdentityModeSetResult,
  BrowserIdentityModeSnapshot,
  BrowserIdentityModeStatus,
  BrowserUserAgentMode
} from '../../../../shared/browser/identity/browser-user-agent-mode'

// This host has no process-wide identity store. Older clients can still call the identity RPCs.
export function isBrowserIdentityModeStoreInitialized(): boolean {
  return false
}

function unavailable(): never {
  throw new Error('Browser identity mode store is not initialized')
}

export function getBrowserIdentityModeSnapshot(): BrowserIdentityModeSnapshot {
  return unavailable()
}

export function getBrowserIdentityModeStatus(): BrowserIdentityModeStatus {
  return unavailable()
}

// Keep concurrent changes ordered, including their rejection callbacks.
let modeWriteChain: Promise<void> = Promise.resolve()

export function setBrowserIdentityMode(
  _mode: BrowserUserAgentMode,
  _options: { reset?: boolean } = {}
): Promise<BrowserIdentityModeSetResult> {
  const next = modeWriteChain.then(async () => unavailable())
  modeWriteChain = next.catch(() => undefined)
  return next
}
