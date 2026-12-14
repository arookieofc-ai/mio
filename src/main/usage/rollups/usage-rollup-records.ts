/** Event providers share token rollups but keep their extra metric generic: Codex pricing and OpenCode cost need no nullable union. */

import type { AgentUsageTokenTotals } from '../../../shared/agent-usage/analytics/usage-analytics-types'
import type { UsageEventAttribution } from '../worktree-attribution/usage-event-attribution'

export type UsageAttributedEventFields = AgentUsageTokenTotals &
  UsageEventAttribution & {
    sessionId: string
    timestamp: string
    model: string | null
  }

type UsageBreakdownRow<TIdentity, TMetric> = AgentUsageTokenTotals &
  TIdentity & { eventCount: number } & TMetric
type UsageBreakdownLocation = Pick<UsageEventAttribution, 'repoId' | 'worktreeId'> & {
  locationKey: string
}
type UsageBreakdownModel = { modelKey: string; modelLabel: string }

export type UsageLocationBreakdown<TMetric> = UsageBreakdownRow<
  UsageBreakdownLocation & Pick<UsageEventAttribution, 'projectLabel'>,
  TMetric
>

export type UsageModelBreakdown<TMetric> = UsageBreakdownRow<UsageBreakdownModel, TMetric>

export type UsageLocationModelBreakdown<TMetric> = UsageBreakdownRow<
  UsageBreakdownLocation & UsageBreakdownModel,
  TMetric
>

export type UsageSession<TMetric> = {
  sessionId: string
  firstTimestamp: string
  lastTimestamp: string
  primaryModel: string | null
  hasMixedModels: boolean
  primaryProjectLabel: string
  hasMixedLocations: boolean
  primaryWorktreeId: string | null
  primaryRepoId: string | null
  eventCount: number
  totalInputTokens: number
  totalCachedInputTokens: number
  totalOutputTokens: number
  totalReasoningOutputTokens: number
  totalTokens: number
  locationBreakdown: UsageLocationBreakdown<TMetric>[]
  modelBreakdown: UsageModelBreakdown<TMetric>[]
  locationModelBreakdown: UsageLocationModelBreakdown<TMetric>[]
} & TMetric

export type UsageDailyAggregate<TMetric> = AgentUsageTokenTotals &
  UsageEventAttribution & {
    model: string | null
    eventCount: number
  } & TMetric

/** How a provider seeds, reads, and combines its one extra metric. */
export type UsageMetricFold<TEvent, TMetric> = {
  empty(): TMetric
  fromEvent(event: TEvent): TMetric
  fold(target: TMetric, source: TMetric): void
}

export function usageDailyAggregateKey(record: {
  day: string
  model: string | null
  projectKey: string
}): string {
  return [record.day, record.model ?? 'unknown', record.projectKey].join('::')
}
