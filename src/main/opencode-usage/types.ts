import type {
  UsageProviderStoreState,
  UsageSourceFileStamp
} from '../usage/provider-lifecycle/usage-provider-store-contract'
import type { UsageEventAttribution } from '../usage/worktree-attribution/usage-event-attribution'
import type { AgentUsageTokenTotals } from '../../shared/agent-usage/analytics/usage-analytics-types'
import type {
  UsageDailyAggregate,
  UsageLocationBreakdown,
  UsageLocationModelBreakdown,
  UsageModelBreakdown,
  UsageSession
} from '../usage/rollups/usage-rollup-records'

export type OpenCodeUsageProcessedDatabase = UsageSourceFileStamp

export type OpenCodeUsageMetric = {
  estimatedCostUsd: number | null
  hasUnpricedModels?: boolean
  cacheWriteInputTokens?: number
}

export type OpenCodeUsageLocationBreakdown = UsageLocationBreakdown<OpenCodeUsageMetric>

export type OpenCodeUsageModelBreakdown = UsageModelBreakdown<OpenCodeUsageMetric>

export type OpenCodeUsageLocationModelBreakdown = UsageLocationModelBreakdown<OpenCodeUsageMetric>

export type OpenCodeUsageSession = UsageSession<OpenCodeUsageMetric>

export type OpenCodeUsageDailyAggregate = UsageDailyAggregate<OpenCodeUsageMetric>

export type OpenCodeUsagePersistedDatabase = OpenCodeUsageProcessedDatabase & {
  sessions: OpenCodeUsageSession[]
  dailyAggregates: OpenCodeUsageDailyAggregate[]
  /** Persist ownership so sibling backups cannot double-count sessions across scans. */
  ownedSessionIds: string[]
  /** Only databases with deferred claims need reparse when an owner disappears. */
  hasDeferredClaims: boolean
}

export type OpenCodeUsagePersistedState = UsageProviderStoreState<
  'processedDatabases',
  OpenCodeUsagePersistedDatabase,
  OpenCodeUsageSession,
  OpenCodeUsageDailyAggregate
>

export type OpenCodeUsageParsedEvent = AgentUsageTokenTotals &
  OpenCodeUsageMetric & {
    sessionId: string
    timestamp: string
    model: string | null
    cwd: string | null
  }

export type OpenCodeUsageAttributedEvent = OpenCodeUsageParsedEvent & UsageEventAttribution
