// Journal instance-bound stop under the activation fence; refuse live/unknown terminal census and deactivate only after proven exit.
import { randomUUID } from 'node:crypto'
import type { MiodActivationRecord } from '../../managed-server/activation/miod-activation-record'
import {
  readMiodActivationRecord,
  writeMiodActivationRecord
} from '../../managed-server/activation/miod-activation-record-store'
import { sameMiodActivationRecord } from '../../managed-server/activation/miod-activation-transaction'
import { writeMiodActivationTransaction } from '../../managed-server/activation/miod-activation-transaction-store'
import { withMiodActivationLock } from '../../managed-server/activation/miod-activation-lock'
import { miodActivationFenceRefusal } from '../../managed-server/activation/miod-activation-fence-hold'
import {
  committedMiodDecommissionRecord,
  createMiodDecommissionTransaction,
  withMiodDecommissionProcessExited,
  withMiodDecommissionStopDispatched
} from '../../managed-server/lifecycle/miod-decommission-transaction'
import { readRemoteMiodManagedStopTarget } from '../../managed-server/lifecycle/miod-managed-remote-stop'
import { settleMiodDecommissionStop } from '../../managed-server/lifecycle/miod-decommission-stop'
import type { MiodSlotOptions } from '../../managed-server/activation/miod-recovery-slot'
import type { MiodManagedRefusal } from '../../../shared/remote-runtime/miod-lifecycle/miod-managed-runtime'
import type { MiodDaemonRetirementVerdict } from '../../../shared/remote-runtime/miod-lifecycle/miod-stop-request'
import type { MiodTerminalCensus } from '../../../shared/remote-runtime/miod-lifecycle/miod-terminal-census'

export type MiodDecommissionResult =
  | {
      outcome: 'decommissioned'
      version: string
      /** The daemon's fate: `retired`, or kept with its terminals (`live`/`unverifiable`). */
      retirement: MiodDaemonRetirementVerdict
    }
  | MiodManagedRefusal

export type MiodDecommissionOptions = MiodSlotOptions & {
  /** Refuse if the host record changed since caller review. */
  record: MiodActivationRecord
  /** Fresh census must prove no live or uncounted terminals. */
  census: MiodTerminalCensus
  now?: () => Date
}

type Refusal = Extract<MiodDecommissionResult, { outcome: 'refused' }>

function refuse(verdict: Refusal['verdict'], code: string, reason: string): Refusal {
  return { outcome: 'refused', verdict, code, reason }
}

function censusRefusal(census: MiodTerminalCensus): Refusal | null {
  if (census.liveSessions === null) {
    return refuse(
      'unverifiable',
      'miod_decommission_census_unavailable',
      'The terminal daemon did not answer a session count, so decommissioning could end ' +
        'running work. Retry when the host answers.'
    )
  }
  if (census.liveSessions > 0) {
    return refuse(
      'live',
      'miod_decommission_terminals_running',
      `${census.liveSessions} terminal${census.liveSessions === 1 ? ' is' : 's are'} still ` +
        'running on this host. Close them before decommissioning the server.'
    )
  }
  return null
}

export async function decommissionRemoteMiod(
  options: MiodDecommissionOptions
): Promise<MiodDecommissionResult> {
  const now = options.now ?? ((): Date => new Date())
  return withMiodActivationLock(
    options,
    async (lock) => {
      const record = await readMiodActivationRecord(options)
      if (!sameMiodActivationRecord(record, options.record)) {
        return refuse(
          'unverifiable',
          'miod_decommission_record_changed',
          'The host activation record changed since it was reviewed. Refresh and try again.'
        )
      }
      const activeVersion = record.active
      if (!activeVersion) {
        return refuse(
          'unverifiable',
          'miod_decommission_nothing_active',
          'No miod version is active on this host, so there is nothing to decommission.'
        )
      }
      const census = censusRefusal(options.census)
      if (census) {
        return census
      }
      const target = await readRemoteMiodManagedStopTarget(options, activeVersion)
      if (target.state === 'refused') {
        return refuse(target.verdict, target.code, target.reason)
      }

      let transaction = createMiodDecommissionTransaction({
        transactionId: randomUUID(),
        recordBefore: { ...record, active: activeVersion },
        now: now()
      })
      await writeMiodActivationTransaction(options, transaction)
      lock.retainOnError()
      const request = {
        schemaVersion: 1 as const,
        transactionId: transaction.transactionId,
        ...target.context,
        // Idle daemon retirement is best-effort; busy daemons retain their terminals.
        retireIdleDaemon: true as const
      }
      // Journal exact stop intent before dispatch so recovery can settle the same request.
      transaction = withMiodDecommissionStopDispatched(transaction, request, now())
      await writeMiodActivationTransaction(options, transaction)

      const settlement = await settleMiodDecommissionStop(options, request)
      if (settlement.state === 'withdrawn') {
        return refuse(settlement.verdict, 'miod_decommission_stop_withdrawn', settlement.reason)
      }
      if (settlement.state === 'unsettled') {
        lock.retain()
        return refuse(settlement.verdict, 'miod_decommission_stop_unsettled', settlement.reason)
      }
      transaction = withMiodDecommissionProcessExited(transaction, now())
      await writeMiodActivationTransaction(options, transaction)
      await writeMiodActivationRecord(options, committedMiodDecommissionRecord(transaction))
      return {
        outcome: 'decommissioned',
        version: activeVersion,
        retirement: settlement.retirement
      }
    },
    async () => {
      const refusal = await miodActivationFenceRefusal(options, 'stop')
      return refuse('unverifiable', refusal.code, refusal.reason)
    }
  )
}
