/** Share event rollups across providers so token-accounting fixes apply consistently. */
import {
  indexUsageSessionBreakdowns,
  usageLocationModelKey,
  type UsageSessionBreakdownIndex
} from './usage-session-breakdown-index'
import { mergeUsageDailyAggregates, mergeUsageSessions } from './usage-rollup-merge'
import { addUsageTotals, emptyUsageTotals, type UsageTokenTotals } from './usage-token-rollups'
import {
  usageDailyAggregateKey,
  type UsageAttributedEventFields,
  type UsageDailyAggregate,
  type UsageMetricFold,
  type UsageSession
} from './usage-rollup-records'

export type UsageEventAggregationOptions<TEvent, TMetric> = {
  metric: UsageMetricFold<TEvent, TMetric>
  /** Codex and OpenCode clone differently today; keep each provider's strategy explicit. */
  cloneSessionForMerge(session: UsageSession<TMetric>): UsageSession<TMetric>
}

export type UsageEventAggregationResult<TMetric> = {
  sessions: UsageSession<TMetric>[]
  dailyAggregates: UsageDailyAggregate<TMetric>[]
}

export function createUsageEventAggregation<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(options: UsageEventAggregationOptions<TEvent, TMetric>) {
  const { metric, cloneSessionForMerge } = options

  function createEmptySession(event: TEvent): UsageSession<TMetric> {
    return {
      sessionId: event.sessionId,
      firstTimestamp: event.timestamp,
      lastTimestamp: event.timestamp,
      primaryModel: event.model,
      hasMixedModels: false,
      primaryProjectLabel: event.projectLabel,
      hasMixedLocations: false,
      primaryWorktreeId: event.worktreeId,
      primaryRepoId: event.repoId,
      eventCount: 0,
      totalInputTokens: 0,
      totalCachedInputTokens: 0,
      totalOutputTokens: 0,
      totalReasoningOutputTokens: 0,
      totalTokens: 0,
      ...metric.empty(),
      locationBreakdown: [],
      modelBreakdown: [],
      locationModelBreakdown: []
    }
  }

  function createEmptyDailyAggregate(event: TEvent): UsageDailyAggregate<TMetric> {
    return {
      day: event.day,
      model: event.model,
      projectKey: event.projectKey,
      projectLabel: event.projectLabel,
      repoId: event.repoId,
      worktreeId: event.worktreeId,
      eventCount: 0,
      ...emptyUsageTotals(),
      ...metric.empty()
    }
  }

  type BreakdownRow<Identity> = Identity & { eventCount: number } & UsageTokenTotals & TMetric

  function defineBreakdownFold<Context, Identity extends object>(
    contextOf: (event: TEvent) => Context,
    keyOf: (context: Context, event: TEvent) => string,
    identityOf: (context: Context, event: TEvent) => Identity
  ) {
    return (
      target: BreakdownRow<Identity>[],
      event: TEvent,
      eventMetric: TMetric,
      index: Map<string, BreakdownRow<Identity>>
    ): void => {
      const context = contextOf(event)
      const existing = index.get(keyOf(context, event))
      if (existing) {
        existing.eventCount++
        addUsageTotals(existing, event)
        metric.fold(existing, eventMetric)
        return
      }

      const entry: BreakdownRow<Identity> = {
        ...identityOf(context, event),
        eventCount: 1,
        inputTokens: event.inputTokens,
        cachedInputTokens: event.cachedInputTokens,
        outputTokens: event.outputTokens,
        reasoningOutputTokens: event.reasoningOutputTokens,
        totalTokens: event.totalTokens,
        ...eventMetric
      }
      target.push(entry)
      index.set(keyOf(context, event), entry)
    }
  }

  const modelKeyOf = (event: TEvent) => event.model ?? 'unknown'
  const modelLabelOf = (event: TEvent) => event.model ?? 'Unknown model'

  const foldLocation = defineBreakdownFold(
    () => null,
    (_, event) => event.projectKey,
    (_, event) => ({
      locationKey: event.projectKey,
      projectLabel: event.projectLabel,
      repoId: event.repoId,
      worktreeId: event.worktreeId
    })
  )
  const foldModel = defineBreakdownFold(
    modelKeyOf,
    (key) => key,
    (key, event) => ({
      modelKey: key,
      modelLabel: modelLabelOf(event)
    })
  )
  const foldLocationModel = defineBreakdownFold(
    modelKeyOf,
    (key, event) => usageLocationModelKey(event.projectKey, key),
    (key, event) => ({
      locationKey: event.projectKey,
      modelKey: key,
      modelLabel: modelLabelOf(event),
      repoId: event.repoId,
      worktreeId: event.worktreeId
    })
  )

  function finalizeSessions(
    sessionsById: Map<string, UsageSession<TMetric>>
  ): UsageSession<TMetric>[] {
    for (const session of sessionsById.values()) {
      session.locationBreakdown.sort((left, right) => right.totalTokens - left.totalTokens)
      session.modelBreakdown.sort((left, right) => right.totalTokens - left.totalTokens)
      const primaryLocation = session.locationBreakdown[0] ?? null
      const primaryModel = session.modelBreakdown[0] ?? null
      session.primaryProjectLabel =
        session.locationBreakdown.length <= 1
          ? (primaryLocation?.projectLabel ?? 'Unknown location')
          : 'Multiple locations'
      session.hasMixedLocations = session.locationBreakdown.length > 1
      session.primaryWorktreeId = primaryLocation?.worktreeId ?? null
      session.primaryRepoId = primaryLocation?.repoId ?? null
      session.primaryModel =
        session.modelBreakdown.length <= 1 ? (primaryModel?.modelLabel ?? null) : 'Mixed models'
      session.hasMixedModels = session.modelBreakdown.length > 1
    }

    return [...sessionsById.values()].sort((left, right) =>
      right.lastTimestamp.localeCompare(left.lastTimestamp)
    )
  }

  function sortDailyAggregates(
    dailyByKey: Map<string, UsageDailyAggregate<TMetric>>
  ): UsageDailyAggregate<TMetric>[] {
    return [...dailyByKey.values()].sort((left, right) =>
      left.day === right.day
        ? left.projectLabel.localeCompare(right.projectLabel)
        : left.day.localeCompare(right.day)
    )
  }

  /** Finalization closes the stream and releases its lookup indexes. */
  function createAccumulator() {
    const sessionsById = new Map<string, UsageSession<TMetric>>()
    const dailyByKey = new Map<string, UsageDailyAggregate<TMetric>>()
    const breakdownsBySession = new Map<string, UsageSessionBreakdownIndex<TMetric>>()
    let result: UsageEventAggregationResult<TMetric> | null = null

    function add(event: TEvent): void {
      if (result) {
        throw new Error('Cannot add usage events after finalization')
      }
      const eventMetric = metric.fromEvent(event)
      const session = sessionsById.get(event.sessionId) ?? createEmptySession(event)
      if (!sessionsById.has(event.sessionId)) {
        sessionsById.set(event.sessionId, session)
      }
      if (event.timestamp < session.firstTimestamp) {
        session.firstTimestamp = event.timestamp
      }
      if (event.timestamp >= session.lastTimestamp) {
        session.lastTimestamp = event.timestamp
      }
      session.eventCount++
      session.totalInputTokens += event.inputTokens
      session.totalCachedInputTokens += event.cachedInputTokens
      session.totalOutputTokens += event.outputTokens
      session.totalReasoningOutputTokens += event.reasoningOutputTokens
      session.totalTokens += event.totalTokens
      metric.fold(session, eventMetric)
      let breakdowns = breakdownsBySession.get(event.sessionId)
      if (!breakdowns) {
        breakdowns = indexUsageSessionBreakdowns(session)
        breakdownsBySession.set(event.sessionId, breakdowns)
      }
      foldLocation(session.locationBreakdown, event, eventMetric, breakdowns.locations)
      foldModel(session.modelBreakdown, event, eventMetric, breakdowns.models)
      foldLocationModel(
        session.locationModelBreakdown,
        event,
        eventMetric,
        breakdowns.locationModels
      )

      const dailyKey = usageDailyAggregateKey(event)
      const daily = dailyByKey.get(dailyKey) ?? createEmptyDailyAggregate(event)
      if (!dailyByKey.has(dailyKey)) {
        dailyByKey.set(dailyKey, daily)
      }
      daily.eventCount++
      addUsageTotals(daily, event)
      metric.fold(daily, eventMetric)
    }

    function finalize(): UsageEventAggregationResult<TMetric> {
      if (result) {
        return result
      }
      result = {
        sessions: finalizeSessions(sessionsById),
        dailyAggregates: sortDailyAggregates(dailyByKey)
      }
      sessionsById.clear()
      dailyByKey.clear()
      breakdownsBySession.clear()
      return result
    }

    return { add, finalize }
  }

  function aggregate(events: TEvent[]) {
    const accumulator = createAccumulator()
    for (const event of events) {
      accumulator.add(event)
    }
    return accumulator.finalize()
  }

  return {
    aggregate,
    createAccumulator,
    finalizeSessions,
    sortDailyAggregates,
    mergeSessions: (
      target: Map<string, UsageSession<TMetric>>,
      sessions: UsageSession<TMetric>[]
    ): void => mergeUsageSessions(target, sessions, { fold: metric.fold, cloneSessionForMerge }),
    mergeDailyAggregates: (
      target: Map<string, UsageDailyAggregate<TMetric>>,
      dailyAggregates: UsageDailyAggregate<TMetric>[]
    ): void => mergeUsageDailyAggregates(target, dailyAggregates, metric.fold)
  }
}
