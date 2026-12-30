import { join } from 'node:path'
import type {
  MuseUsageScope,
  MuseUsageRange,
  MuseUsageSnapshot
} from '../../shared/agent-usage/analytics/muse-usage-types'
import type { UsageStoreHost } from '../usage/usage-store-host'
import { UsageReportingStore } from '../usage/provider-lifecycle/usage-reporting-store'
import { splitUsageCacheFileViaWorker } from '../usage/scan-worker/usage-scan-worker-spawn'
import {
  filterUsageDaily,
  filterUsageSessions
} from '../usage/reporting/range-query/usage-scope-filters'
import { museUsageProvider } from './muse-usage-provider'
import { getDefaultMuseUsageState, normalizeMuseUsageState } from './persisted-state-normalization'
import {
  buildMuseUsageBreakdownRows,
  buildMuseUsageDailyPoints,
  buildMuseUsageRecentSessions,
  buildMuseUsageSummary
} from './snapshot-rollups'
import type { MuseUsagePersistedState } from './types'

export class MuseUsageStore extends UsageReportingStore<
  'processedFiles',
  MuseUsagePersistedState,
  'hasAnyMuseData',
  MuseUsageSnapshot
> {
  constructor(host: UsageStoreHost) {
    super(host, {
      logTag: '[muse-usage]',
      resolveCacheFile: () => join(host.userDataPath, 'mio-muse-usage.json'),
      createDefaultState: getDefaultMuseUsageState,
      normalizeState: normalizeMuseUsageState,
      sourceKey: 'processedFiles',
      dataPresenceKey: 'hasAnyMuseData',
      scan: museUsageProvider.scan,
      splitCacheFile: splitUsageCacheFileViaWorker,
      report: {
        summary: (state, scope, range) =>
          buildMuseUsageSummary(
            scope,
            range,
            filterUsageDaily(state.dailyAggregates, scope, range),
            filterUsageSessions(state.sessions, scope, range)
          ),
        daily: (state, scope, range) =>
          buildMuseUsageDailyPoints(
            filterUsageDaily(state.dailyAggregates, scope, range),
            filterUsageSessions(state.sessions, scope, range)
          ),
        breakdown: (state, scope, range, kind) =>
          buildMuseUsageBreakdownRows(
            kind,
            scope,
            filterUsageDaily(state.dailyAggregates, scope, range),
            filterUsageSessions(state.sessions, scope, range)
          ),
        recentSessions: (state, scope, range, limit) =>
          buildMuseUsageRecentSessions(filterUsageSessions(state.sessions, scope, range), limit)
      }
    })
  }

  override getSnapshot(
    scope: MuseUsageScope,
    range: MuseUsageRange,
    recentSessionLimit = 10
  ): MuseUsageSnapshot {
    const daily = filterUsageDaily(this.state.dailyAggregates, scope, range)
    const sessions = filterUsageSessions(this.state.sessions, scope, range)
    return {
      scanState: this.getScanState(),
      summary: buildMuseUsageSummary(scope, range, daily, sessions),
      daily: buildMuseUsageDailyPoints(daily, sessions),
      modelBreakdown: buildMuseUsageBreakdownRows('model', scope, daily, sessions),
      projectBreakdown: buildMuseUsageBreakdownRows('project', scope, daily, sessions),
      recentSessions: buildMuseUsageRecentSessions(sessions, recentSessionLimit)
    }
  }
}
