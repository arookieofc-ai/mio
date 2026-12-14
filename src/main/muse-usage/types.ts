import type {
  UsageProviderStoreState,
  UsageSourceFileStamp
} from '../usage/provider-lifecycle/usage-provider-store-contract'
import type { UsageEventAttribution } from '../usage/worktree-attribution/usage-event-attribution'
import type { UsageDailyAggregate, UsageSession } from '../usage/rollups/usage-rollup-records'
import type { AgentUsageTokenTotals } from '../../shared/agent-usage/analytics/usage-analytics-types'

// Muse supplies no prices for rollups.
export type MuseUsageMetric = Record<never, never>
export type MuseUsageSession = UsageSession<MuseUsageMetric>
export type MuseUsageDailyAggregate = UsageDailyAggregate<MuseUsageMetric>

export type MuseUsageProcessedFile = UsageSourceFileStamp

export type MuseUsagePersistedFile = MuseUsageProcessedFile & {
  sessions: MuseUsageSession[]
  dailyAggregates: MuseUsageDailyAggregate[]
  /** Prevent copied events from counting in multiple logs. */
  ownedEventKeys: string[]
  /** Reparse deferred files when their event owner disappears. */
  hasDeferredClaims: boolean
  /** Subagent logs inherit parent workspace attribution. */
  sessionCwd: string | null
  /** Reparse when inherited parent cwd changes. */
  inheritedCwd: string | null
}

export type MuseUsagePersistedState = UsageProviderStoreState<
  'processedFiles',
  MuseUsagePersistedFile,
  MuseUsageSession,
  MuseUsageDailyAggregate
>

export type MuseUsageParsedEvent = AgentUsageTokenTotals & {
  sessionId: string
  timestamp: string
  eventKey: string
  model: string | null
  cwd: string | null
}

export type MuseUsageAttributedEvent = MuseUsageParsedEvent & UsageEventAttribution
