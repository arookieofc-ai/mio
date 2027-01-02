import {
  MOBILE_RELAY_CLOSE_CODE,
  MOBILE_RELAY_PHONE_CLOSE_REASON
} from '../../../../src/shared/remote-runtime/relay/mobile-relay-close-codes'
import { RelayOuterError } from '../encryption/mobile-relay-e2ee-link'
import { RelayConnectivityHandoff } from './relay-connectivity-handoff'

export class RelayRecoveryFailureCount {
  private count = 0
  private attachTimeoutRedialSpent = false
  private reporter: ((count: number) => void) | null = null
  /** The connectivity handoffs this streak was counted across (STA-20052). */
  readonly handoffs = new RelayConnectivityHandoff()
  /** The last recorded failure was of a dial from before the newest handoff: it was not counted. */
  staleDial = false

  constructor(private readonly stableConnectionMs: number) {}

  current(): number {
    return this.count
  }

  reportTo(reporter: (count: number) => void): void {
    this.reporter = reporter
    reporter(this.count)
  }

  record(resetFirst: boolean): number {
    if (resetFirst) {
      this.attachTimeoutRedialSpent = false
    }
    this.update((resetFirst ? 0 : this.count) + 1)
    return this.count
  }

  // Why: one quick redial per streak; a desktop whose data link keeps missing
  // the attach deadline falls back to the known-offline wait.
  /** Books what a failure was; true for the one quick redial a host-offline attach timeout gets. */
  noteFailure(hostOffline: boolean, error: Error | null): boolean {
    this.handoffs.noteFailure(hostOffline)
    // HOST_OFFLINE is the relay's authoritative answer, whichever network the dial left on.
    this.staleDial &&= !hostOffline
    return hostOffline && this.claimAttachTimeoutRedial(error)
  }

  claimAttachTimeoutRedial(error: Error | null): boolean {
    if (!isHostAttachTimeout(error) || this.attachTimeoutRedialSpent) {
      return false
    }
    this.attachTimeoutRedialSpent = true
    return true
  }

  recordAfterConnection(connectedAt: number | null, now: number): number {
    this.staleDial = this.handoffs.takeStaleDial()
    return this.staleDial
      ? this.count
      : this.record(connectedAt != null && now - connectedAt >= this.stableConnectionMs)
  }

  // A restarted streak redials now, which covers every handoff reported before it.
  reset(): void {
    this.attachTimeoutRedialSpent = false
    this.update(0)
    this.handoffs.cover()
  }

  private update(count: number): void {
    if (this.count === count) {
      return
    }
    this.count = count
    this.reporter?.(count)
  }
}

// Attach timeout means desktop control was seated; retry the same cell rather than re-resolving its assignment.
export function isHostAttachTimeout(error: Error | null): boolean {
  return (
    error instanceof RelayOuterError &&
    error.code === MOBILE_RELAY_CLOSE_CODE.HOST_OFFLINE &&
    error.closeReason === MOBILE_RELAY_PHONE_CLOSE_REASON.HOST_ATTACH_TIMEOUT
  )
}
