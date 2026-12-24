import type {
  OpenCodeUsageBreakdownKind,
  OpenCodeUsageBreakdownRow,
  OpenCodeUsageRange,
  OpenCodeUsageScope,
  OpenCodeUsageSummary
} from '../../shared/agent-usage/analytics/opencode-usage-types'
import type { OpenCodeUsageDailyAggregate, OpenCodeUsageSession } from './types'
import {
  addUsageTotals,
  buildUsageDailyPoints,
  buildUsageTopKeys,
  countUsageBreakdownSessions,
  emptyUsageTotals
} from '../usage/rollups/usage-token-rollups'

export { buildUsageRecentSessions as buildOpenCodeUsageRecentSessions } from '../usage/rollups/usage-token-rollups'

export function buildOpenCodeUsageDailyPoints(
  daily: OpenCodeUsageDailyAggregate[],
  sessions: OpenCodeUsageSession[]
) {
  return buildUsageDailyPoints(daily, sessions, (row) => row.estimatedCostUsd)
}

function addCost(left: number | null, right: number | null): number | null {
  if (left === null && right === null) {
    return null
  }
  return (left ?? 0) + (right ?? 0)
}

export function buildOpenCodeUsageSummary(
  scope: OpenCodeUsageScope,
  range: OpenCodeUsageRange,
  filteredDaily: OpenCodeUsageDailyAggregate[],
  filteredSessions: OpenCodeUsageSession[]
): OpenCodeUsageSummary {
  const totals = emptyUsageTotals()
  let events = 0
  let estimatedCostUsd: number | null = null
  let hasUnpricedModels = false
  let cacheWriteInputTokens = 0

  for (const row of filteredDaily) {
    addUsageTotals(totals, row)
    events += row.eventCount
    estimatedCostUsd = addCost(estimatedCostUsd, row.estimatedCostUsd)
    hasUnpricedModels ||= !!row.hasUnpricedModels || row.estimatedCostUsd === null
    cacheWriteInputTokens += row.cacheWriteInputTokens ?? 0
  }

  const { topModel, topProject } = buildUsageTopKeys(filteredDaily, (row) => row.totalTokens)

  return {
    scope,
    range,
    sessions: filteredSessions.length,
    events,
    ...totals,
    estimatedCostUsd,
    hasUnpricedModels,
    cacheWriteInputTokens,
    topModel,
    topProject,
    hasAnyOpenCodeData: filteredSessions.length > 0 || filteredDaily.length > 0
  }
}

export function buildOpenCodeUsageBreakdownRows(
  kind: OpenCodeUsageBreakdownKind,
  filteredDaily: OpenCodeUsageDailyAggregate[],
  filteredSessions: OpenCodeUsageSession[]
): OpenCodeUsageBreakdownRow[] {
  const rows = new Map<string, OpenCodeUsageBreakdownRow>()

  for (const daily of filteredDaily) {
    const key = kind === 'model' ? (daily.model ?? 'unknown') : daily.projectKey
    const label = kind === 'model' ? (daily.model ?? 'Unknown model') : daily.projectLabel
    const existing = rows.get(key) ?? {
      key,
      label,
      sessions: 0,
      events: 0,
      ...emptyUsageTotals(),
      estimatedCostUsd: null
    }
    existing.events += daily.eventCount
    addUsageTotals(existing, daily)
    existing.estimatedCostUsd = addCost(existing.estimatedCostUsd, daily.estimatedCostUsd)
    rows.set(key, existing)
  }

  countUsageBreakdownSessions(
    rows,
    filteredSessions,
    (session) =>
      kind === 'model'
        ? session.modelBreakdown.map((entry) => entry.modelKey)
        : session.locationBreakdown.map((entry) => entry.locationKey),
    false
  )

  return [...rows.values()].sort((left, right) => right.totalTokens - left.totalTokens)
}
