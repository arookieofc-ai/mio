import type { StructuredAgentSessionHostDeps as HostDeps } from '../host/structured-agent-session-host-types'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'
import type { sendStructuredAgentSessionTurn } from '../operations/structured-agent-session-host-mutations'
import type { UsageLimitCutReads } from './structured-agent-session-usage-limit-cold-cuts'
import type { UsageLimitAccountHolds } from './structured-agent-session-usage-limit-account-hold'
import type { UsageLimitContinueAttempt } from './structured-agent-session-usage-limit-disposition'
import type { HostUsageLimitCut } from './structured-agent-session-usage-limit-chain'

export type UsageLimitContinueDeps = UsageLimitCutReads & {
  host: Pick<
    HostDeps,
    'usageLimitAutoContinue' | 'logger' | 'launchAccountHome' | 'ephemeralSession'
  > & {
    store: Pick<
      AgentSessionRecordStore,
      | 'listVisibleSessionIds'
      | 'getRecord'
      | 'hostId'
      | 'isSessionTabVisible'
      | 'listBackgroundSessionIds'
      | 'isSessionInBackground'
      | 'cancelUsageLimitContinue'
    >
  }
  serialize: <T>(id: string, run: () => Promise<T>) => Promise<T>
  send: (
    params: Parameters<typeof sendStructuredAgentSessionTurn>[2]
  ) => ReturnType<typeof sendStructuredAgentSessionTurn>
  publish: (id: string) => void
  /** Runs after the automatic continue `continueId` was accepted; never rejects. */
  resumeStoppedGoal?: (id: string, continueId: string) => Promise<void>
  agentBusy?: (id: string) => boolean
  /** Release queued mail once this cut's quota is ready and no automatic continue will come. */
  updateMailHold?: (
    id: string,
    saved: HostUsageLimitCut,
    cut: HostUsageLimitCut,
    holds: UsageLimitAccountHolds,
    attempts: ReadonlyMap<string, UsageLimitContinueAttempt>
  ) => Promise<void>
  hasLiveAgent?: (id: string) => boolean
  now: () => number
}
