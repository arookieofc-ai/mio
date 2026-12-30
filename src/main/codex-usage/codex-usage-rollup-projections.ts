import {
  addUsagePriceEstimate,
  addUsageTotals,
  buildUsageDailyPoints,
  buildUsageTopKeys,
  countUsageBreakdownSessions,
  emptyUsagePriceEstimate,
  emptyUsageTotals,
  usageLocationsInScope
} from '../usage/rollups/usage-token-rollups'
import type {
  CodexUsageBreakdownKind,
  CodexUsageBreakdownRow,
  CodexUsageDailyPoint,
  CodexUsageRange,
  CodexUsageScope,
  CodexUsageSummary
} from '../../shared/agent-usage/analytics/codex-usage-types'
import type { CodexLongContextTokens, CodexUsagePersistedState } from './types'
import { estimateCostUsd } from './codex-usage-cost-estimate'
import { getScopedSessionModels } from './codex-usage-scope-filters'
import {
  filterUsageDaily,
  filterUsageSessions
} from '../usage/reporting/range-query/usage-scope-filters'

export function buildSummary(
  state: CodexUsagePersistedState,
  scope: CodexUsageScope,
  range: CodexUsageRange
): CodexUsageSummary {
  const filteredDaily = filterUsageDaily(state.dailyAggregates, scope, range)
  const filteredSessions = filterUsageSessions(state.sessions, scope, range)

  const totals = emptyUsageTotals()
  let events = 0
  const pricing = emptyUsagePriceEstimate()
  for (const row of filteredDaily) {
    addUsageTotals(totals, row)
    events += row.eventCount
    addUsagePriceEstimate(pricing, estimateCostUsd(row.model, row))
  }

  const { topModel, topProject } = buildUsageTopKeys(filteredDaily, (row) => row.totalTokens)

  return {
    scope,
    range,
    sessions: filteredSessions.length,
    events,
    ...totals,
    ...pricing,
    topModel,
    topProject,
    hasAnyCodexData: filteredSessions.length > 0 || filteredDaily.length > 0
  }
}

export function buildDaily(
  state: CodexUsagePersistedState,
  scope: CodexUsageScope,
  range: CodexUsageRange
): CodexUsageDailyPoint[] {
  return buildUsageDailyPoints(
    filterUsageDaily(state.dailyAggregates, scope, range),
    filterUsageSessions(state.sessions, scope, range),
    (row) => estimateCostUsd(row.model, row)
  )
}

export function buildBreakdown(
  state: CodexUsagePersistedState,
  scope: CodexUsageScope,
  range: CodexUsageRange,
  kind: CodexUsageBreakdownKind
): CodexUsageBreakdownRow[] {
  const rows = new Map<string, CodexUsageBreakdownRow>()
  // Keep billing-only long-context counts out of renderer-facing rows.
  const longContextByKey = new Map<string, CodexLongContextTokens>()
  const filteredDaily = filterUsageDaily(state.dailyAggregates, scope, range)
  if (filteredDaily.length === 0) {
    return []
  }
  const filteredSessions = filterUsageSessions(state.sessions, scope, range)

  for (const daily of filteredDaily) {
    const key = kind === 'model' ? (daily.model ?? 'unknown') : daily.projectKey
    const label = kind === 'model' ? (daily.model ?? 'Unknown model') : daily.projectLabel
    const existing = rows.get(key) ?? {
      key,
      label,
      sessions: 0,
      events: 0,
      ...emptyUsageTotals(),
      estimatedCostUsd: null,
      hasInferredPricing: false
    }
    existing.events += daily.eventCount
    addUsageTotals(existing, daily)
    existing.hasInferredPricing ||= daily.hasInferredPricing
    rows.set(key, existing)
    const longContext = longContextByKey.get(key) ?? {
      longContextInputTokens: 0,
      longContextCachedInputTokens: 0,
      longContextOutputTokens: 0
    }
    longContext.longContextInputTokens += daily.longContextInputTokens
    longContext.longContextCachedInputTokens += daily.longContextCachedInputTokens
    longContext.longContextOutputTokens += daily.longContextOutputTokens
    longContextByKey.set(key, longContext)
  }

  countUsageBreakdownSessions(
    rows,
    filteredSessions,
    (session) =>
      kind === 'model'
        ? getScopedSessionModels(session, scope).map((entry) => entry.modelKey)
        : usageLocationsInScope(session.locationBreakdown, scope).map((entry) => entry.locationKey),
    true
  )

  for (const row of rows.values()) {
    const longContext = longContextByKey.get(row.key)
    row.estimatedCostUsd =
      kind === 'model' && longContext ? estimateCostUsd(row.key, { ...row, ...longContext }) : null
  }

  return [...rows.values()].sort((left, right) => right.totalTokens - left.totalTokens)
}
