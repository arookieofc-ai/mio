import { getLocalUsageDay } from '../reporting/range-query/usage-calendar-range'
import { highestUsageKey } from './highest-usage-key'
import type {
  AgentUsageSessionRow,
  AgentUsageTokenTotals,
  UsageDailyMetrics,
  UsageDailyModel
} from '../../../shared/agent-usage/analytics/usage-analytics-types'

export type UsageTokenTotals = AgentUsageTokenTotals

export type UsageSessionRollupInput = {
  sessionId: string
  firstTimestamp: string
  lastTimestamp: string
  primaryProjectLabel: string
  primaryModel: string | null
  eventCount: number
  totalInputTokens: number
  totalCachedInputTokens: number
  totalOutputTokens: number
  totalReasoningOutputTokens: number
  totalTokens: number
}

export type UsageSessionRollup = AgentUsageSessionRow

export function emptyUsageTotals(): UsageTokenTotals {
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
    totalTokens: 0
  }
}

export function addUsageTotals(target: UsageTokenTotals, row: UsageTokenTotals): void {
  target.inputTokens += row.inputTokens
  target.cachedInputTokens += row.cachedInputTokens
  target.outputTokens += row.outputTokens
  target.reasoningOutputTokens += row.reasoningOutputTokens
  target.totalTokens += row.totalTokens
}

type UsagePriceEstimate = {
  estimatedCostUsd: number | null
  hasUnpricedModels: boolean
}

export function emptyUsagePriceEstimate(): UsagePriceEstimate {
  return { estimatedCostUsd: null, hasUnpricedModels: false }
}

export function addUsagePriceEstimate(estimate: UsagePriceEstimate, cost: number | null): void {
  if (cost !== null) {
    estimate.estimatedCostUsd = (estimate.estimatedCostUsd ?? 0) + cost
  } else {
    estimate.hasUnpricedModels = true
  }
}

export function buildUsageTopKeys<Row extends { model: string | null; projectLabel: string }>(
  rows: readonly Row[],
  tokenCount: (row: Row) => number
): { topModel: string | null; topProject: string | null } {
  const byModel = new Map<string, number>()
  const byProject = new Map<string, number>()
  for (const row of rows) {
    const tokens = tokenCount(row)
    const model = row.model ?? 'Unknown model'
    byModel.set(model, (byModel.get(model) ?? 0) + tokens)
    byProject.set(row.projectLabel, (byProject.get(row.projectLabel) ?? 0) + tokens)
  }
  return { topModel: highestUsageKey(byModel), topProject: highestUsageKey(byProject) }
}

export function countUsageBreakdownSessions<Session>(
  rows: ReadonlyMap<string, { sessions: number }>,
  sessions: readonly Session[],
  sessionKeys: (session: Session) => Iterable<string>,
  distinct: boolean
): void {
  for (const session of sessions) {
    const keys = distinct ? new Set(sessionKeys(session)) : sessionKeys(session)
    for (const key of keys) {
      const row = rows.get(key)
      if (row) {
        row.sessions++
      }
    }
  }
}

export function usageSessionDurationMinutes({
  firstTimestamp,
  lastTimestamp
}: Pick<UsageSessionRollupInput, 'firstTimestamp' | 'lastTimestamp'>): number {
  return Math.max(
    0,
    Math.round((new Date(lastTimestamp).getTime() - new Date(firstTimestamp).getTime()) / 60_000)
  )
}

export function usageLocationsInScope<Location extends { worktreeId: string | null }>(
  locations: readonly Location[],
  scope: 'all' | 'mio'
): Location[] {
  return locations.filter((entry) => scope === 'all' || entry.worktreeId !== null)
}

export function usageSessionRowLocations<Location extends { worktreeId: string | null }>(
  locations: Location[],
  scope: 'all' | 'mio'
): Location[] {
  const matching = usageLocationsInScope(locations, scope)
  return matching.length > 0 ? matching : locations
}

type DailySource = {
  day: string
  model: string | null
  hasInferredPricing?: boolean
  hasUnpricedModels?: boolean
}

export function buildUsageDailyReport<Row extends DailySource, Totals extends object>(
  rows: readonly Row[],
  sessions: readonly { lastTimestamp: string }[],
  empty: () => Totals,
  add: (target: Totals, row: Row) => { tokens: number; activity: number; cost: number | null }
): (Totals & Required<UsageDailyMetrics>)[] {
  type Point = Totals & Required<UsageDailyMetrics>
  const byDay = new Map<string, { point: Point; models: Map<string | null, UsageDailyModel> }>()
  function forDay(day: string) {
    let entry = byDay.get(day)
    if (!entry) {
      entry = {
        point: {
          ...empty(),
          day,
          activityCount: 0,
          sessions: 0,
          models: [],
          ...emptyUsagePriceEstimate()
        },
        models: new Map()
      }
      byDay.set(day, entry)
    }
    return entry
  }
  for (const row of rows) {
    const { point, models } = forDay(row.day)
    const { tokens, activity, cost } = add(point, row)
    point.activityCount += activity
    addUsagePriceEstimate(point, cost)
    point.hasUnpricedModels ||= !!row.hasUnpricedModels
    let model = models.get(row.model)
    if (!model) {
      model = { model: row.model, tokens: 0, estimatedCostUsd: null }
      models.set(row.model, model)
      point.models.push(model)
    }
    model.tokens += tokens
    if (cost !== null) {
      model.estimatedCostUsd = (model.estimatedCostUsd ?? 0) + cost
    }
    if (row.hasInferredPricing) {
      model.hasInferredPricing = true
    }
  }
  for (const session of sessions) {
    const day = getLocalUsageDay(session.lastTimestamp)
    if (day) {
      forDay(day).point.sessions++
    }
  }
  return [...byDay.values()].map(({ point }) => point).sort((a, b) => a.day.localeCompare(b.day))
}

type DailyEventTotals = UsageTokenTotals & { cacheWriteInputTokens?: number }

export function buildUsageDailyPoints<
  Row extends DailySource & DailyEventTotals & { eventCount: number }
>(
  rows: readonly Row[],
  sessions: readonly { lastTimestamp: string }[],
  price?: (row: Row) => number | null
) {
  return buildUsageDailyReport(
    rows,
    sessions,
    (): DailyEventTotals => emptyUsageTotals(),
    (target, row) => {
      addUsageTotals(target, row)
      if (row.cacheWriteInputTokens !== undefined) {
        target.cacheWriteInputTokens =
          (target.cacheWriteInputTokens ?? 0) + row.cacheWriteInputTokens
      }
      return { tokens: row.totalTokens, activity: row.eventCount, cost: price?.(row) ?? null }
    }
  )
}

export function buildUsageRecentSessions(
  filteredSessions: readonly UsageSessionRollupInput[],
  limit = 10
): UsageSessionRollup[] {
  return filteredSessions.slice(0, limit).map((session) => ({
    sessionId: session.sessionId,
    lastActiveAt: session.lastTimestamp,
    durationMinutes: usageSessionDurationMinutes(session),
    projectLabel: session.primaryProjectLabel,
    model: session.primaryModel,
    events: session.eventCount,
    inputTokens: session.totalInputTokens,
    cachedInputTokens: session.totalCachedInputTokens,
    outputTokens: session.totalOutputTokens,
    reasoningOutputTokens: session.totalReasoningOutputTokens,
    totalTokens: session.totalTokens
  }))
}
