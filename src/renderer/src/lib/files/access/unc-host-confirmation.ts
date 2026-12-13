import {
  parseUncHostNotAllowedError,
  UncHostAccessCancelledError
} from '../../../../../shared/file-access/local-file-access'
import {
  normalizeUncHostKey,
  type UncHostConfirmDecision
} from '../../../../../shared/file-access/unc-host'
import { approveUncHostForAccess, persistUncHostApproval } from './unc-host-approval'

type ConfirmUncHost = (host: string) => Promise<UncHostConfirmDecision>

let registeredHandler: ConfirmUncHost | null = null
const inFlightConfirmations = new Map<string, Promise<UncHostConfirmDecision>>()
const cancelledBackgroundUncHosts = new Set<string>()

/** The in-app dialog host registers here; without it every request cancels. */
export function registerUncHostConfirmationHandler(handler: ConfirmUncHost): () => void {
  registeredHandler = handler
  return () => {
    if (registeredHandler === handler) {
      registeredHandler = null
    }
  }
}

function hostApprovalKey(rawHost: string): string {
  return normalizeUncHostKey(rawHost) || rawHost.toLowerCase()
}

/** Ask once per host; concurrent reads of one share share a single prompt. */
export function confirmUncHostAccess(rawHost: string): Promise<UncHostConfirmDecision> {
  const key = hostApprovalKey(rawHost)
  const existing = inFlightConfirmations.get(key)
  if (existing) {
    return existing
  }
  const handler = registeredHandler
  const request = (handler ? handler(rawHost) : Promise.resolve('cancel' as const))
    .then((decision) => {
      if (decision !== 'cancel') {
        approveUncHostForAccess(rawHost)
        if (decision === 'always-allow') {
          void persistUncHostApproval(rawHost)
        }
      }
      return decision
    })
    .finally(() => {
      inFlightConfirmations.delete(key)
    })
  inFlightConfirmations.set(key, request)
  return request
}

/**
 * Run a user-initiated or restored-tab local file operation; if the host refuses an unapproved
 * external Windows UNC host, prompt once per host and retry when approved.
 * When `stickyCancel` is true (background/restored reads), cancelling remembers the refusal
 * for this session so retries and conflict scans do not re-prompt until an explicit user open approves it.
 */
export async function withUncHostConfirmation<T>(
  operation: () => Promise<T>,
  options: { stickyCancel?: boolean } = {}
): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    const uncHost = parseUncHostNotAllowedError(error)
    const confirm =
      typeof window !== 'undefined' ? window.api?.shell?.confirmUncHostAccess : undefined
    if (!uncHost || !confirm) {
      throw error
    }
    const key = hostApprovalKey(uncHost)
    if (options.stickyCancel && cancelledBackgroundUncHosts.has(key)) {
      throw new UncHostAccessCancelledError(uncHost)
    }
    const decision = await confirm(uncHost)
    if (decision === 'cancel') {
      cancelledBackgroundUncHosts.add(key)
      throw new UncHostAccessCancelledError(uncHost)
    }
    cancelledBackgroundUncHosts.delete(key)
    return operation()
  }
}

export function clearCancelledUncHostsForTest(): void {
  cancelledBackgroundUncHosts.clear()
}
