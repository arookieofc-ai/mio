/** C4 recovery uses bounded relaunch backoff, then census before publishing terminal verdicts. Recovery is never a user action, so it needs a confirmed-running distro and never boots one (E9). */
import { MiodHostUnsupportedError } from '../../miod/diagnostics/miod-host-unavailable'
import {
  MiodManagedIdentityError,
  MiodManagedPairingRejectedError
} from '../../managed-server/lifecycle/miod-managed-tunnel-identity'
import type { MiodTerminalCensus } from '../../../shared/remote-runtime/miod-lifecycle/miod-terminal-census'
import { wslHostStatusDetailText } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-failure-copy'
import type { WslRunningDistrosRead } from '../discovery/wsl-background-distro-gate'
import { wslDistroHolderKey } from '../discovery/wsl-distro-holder-record'
import type { WslMiodConnection } from './wsl-miod-connection-types'
import type { WslMiodConnectOptions } from './wsl-miod-connection'
import type { WslMiodConnectionStatus } from './wsl-miod-connection-status'
import type { WslLivenessVerdict } from './wsl-miod-liveness-verdict'
import type { WslMiodReconnectBackoff } from './wsl-miod-reconnect-backoff'

export function isFinalWslMiodFailure(error: unknown): error is Error {
  return (
    error instanceof MiodHostUnsupportedError ||
    error instanceof MiodManagedPairingRejectedError ||
    (error instanceof MiodManagedIdentityError &&
      (error.sealed || error.kind === 'replaced-server'))
  )
}

export type WslMiodRecoveryReason = 'miod-exited' | 'distro-restarted' | 'distro-stopped'

export type WslMiodRecoveryContext = {
  distro: string
  backoff: WslMiodReconnectBackoff
  now: () => number
  /** False once the distro stopped being supervised or a newer recovery took over. */
  current: () => boolean
  wait: (delayMs: number) => Promise<void>
  publish: (status: WslMiodConnectionStatus) => void
  ensure: (options: WslMiodConnectOptions) => Promise<WslMiodConnection>
  collectCensus: (connection: WslMiodConnection) => Promise<MiodTerminalCensus>
  /** Records the new miod's identity and holds a fresh watch. */
  arm: (connection: WslMiodConnection) => Promise<void>
  readRunning: () => Promise<WslRunningDistrosRead>
}

/** Ends ready, failed, or with the verdict the background gate found instead (returned). */
export async function recoverWslMiod(
  context: WslMiodRecoveryContext,
  reason: WslMiodRecoveryReason
): Promise<WslLivenessVerdict | null> {
  const terminals = reason === 'miod-exited' ? 'unverifiable' : 'exited'
  for (;;) {
    const decision = context.backoff.next(context.now())
    if (decision.kind === 'give-up') {
      const gaveUp = wslHostStatusDetailText('restartGaveUp', {
        distro: context.distro,
        count: decision.attempts
      })
      context.publish({
        state: 'failed',
        reason: gaveUp.text,
        reasonCode: gaveUp.code,
        reasonParams: gaveUp.params,
        terminals
      })
      return null
    }
    const reconnecting = {
      state: 'reconnecting',
      reason,
      attempt: decision.attempt,
      terminals
    } as const
    context.publish({ ...reconnecting, retryInMs: decision.delayMs })
    await context.wait(decision.delayMs)
    if (!context.current()) {
      return null
    }
    const gate = backgroundRecoveryGate(await context.readRunning(), context.distro)
    if (gate || !context.current()) {
      return gate
    }
    try {
      const connection = await context.ensure({
        status: {
          pending: { ...reconnecting, retryInMs: null },
          ready: { ...reconnecting, reason: 'census', retryInMs: null }
        }
      })
      if (!context.current()) {
        return null
      }
      // Recount before marking terminals; the daemon may have preserved all sessions across miod loss.
      const census = await context.collectCensus(connection)
      await context.arm(connection)
      if (context.current()) {
        context.publish({ state: 'ready', census })
      }
      return null
    } catch (error) {
      console.warn(
        `[wsl] reconnect to ${context.distro} failed:`,
        error instanceof Error ? error.message : error
      )
      if (!context.current()) {
        return null
      }
      // Provably final (unsupported distro, changed account, sealed refusals); an unclassified `foreign` answer may be a restart, so it backs off.
      if (isFinalWslMiodFailure(error)) {
        context.publish({ state: 'failed', reason: error.message, terminals })
        return null
      }
    }
  }
}

/** null lets a background recovery go ahead: the distro is confirmed running. */
export function backgroundRecoveryGate(
  running: WslRunningDistrosRead,
  distro: string
): WslLivenessVerdict | null {
  if (running.status !== 'confirmed') {
    return { kind: 'unverifiable', reason: 'running-list-unavailable' }
  }
  const key = wslDistroHolderKey(distro)
  return running.distros.some((candidate) => wslDistroHolderKey(candidate) === key)
    ? null
    : { kind: 'distro-stopped', corroborated: false }
}
