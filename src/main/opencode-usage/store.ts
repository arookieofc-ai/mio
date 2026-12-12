import { codexOpenCodeTokenDays } from '../usage/reporting/token-usage/agent-token-usage'
import { join } from 'node:path'
import type { OpenCodeUsageSnapshot } from '../../shared/agent-usage/analytics/opencode-usage-types'
import type { UsageStoreHost } from '../usage/usage-store-host'
import type { OpenCodeUsagePersistedState } from './types'
import { openCodeUsageProvider } from './opencode-usage-provider'
import { getDefaultState, normalizePersistedState } from './persisted-state-normalization'
import {
  filterDailyAggregatesByScopeAndRange,
  filterSessionsByScopeAndRange
} from './scope-range-filter'
import {
  buildOpenCodeUsageBreakdownRows,
  buildOpenCodeUsageDailyPoints,
  buildOpenCodeUsageRecentSessions,
  buildOpenCodeUsageSummary
} from './snapshot-rollups'
import { UsageReportingStore } from '../usage/provider-lifecycle/usage-reporting-store'
import { splitUsageCacheFileViaWorker } from '../usage/scan-worker/usage-scan-worker-spawn'

export class OpenCodeUsageStore extends UsageReportingStore<
  'processedDatabases',
  OpenCodeUsagePersistedState,
  'hasAnyOpenCodeData',
  OpenCodeUsageSnapshot
> {
  constructor(host: UsageStoreHost) {
    super(host, {
      tokenUsage: {
        provider: 'opencode',
        selectDays: (state) => codexOpenCodeTokenDays(state.dailyAggregates)
      },
      logTag: '[opencode-usage]',
      resolveCacheFile: () => join(host.userDataPath, 'mio-opencode-usage.json'),
      createDefaultState: getDefaultState,
      normalizeState: normalizePersistedState,
      sourceKey: 'processedDatabases',
      dataPresenceKey: 'hasAnyOpenCodeData',
      scan: openCodeUsageProvider.scan,
      splitCacheFile: splitUsageCacheFileViaWorker,
      report: {
        summary: (state, scope, range) =>
          buildOpenCodeUsageSummary(
            scope,
            range,
            filterDailyAggregatesByScopeAndRange(state.dailyAggregates, scope, range),
            filterSessionsByScopeAndRange(state.sessions, scope, range)
          ),
        daily: (state, scope, range) =>
          buildOpenCodeUsageDailyPoints(
            filterDailyAggregatesByScopeAndRange(state.dailyAggregates, scope, range)
          ),
        breakdown: (state, scope, range, kind) =>
          buildOpenCodeUsageBreakdownRows(
            kind,
            filterDailyAggregatesByScopeAndRange(state.dailyAggregates, scope, range),
            filterSessionsByScopeAndRange(state.sessions, scope, range)
          ),
        recentSessions: (state, scope, range, limit) =>
          buildOpenCodeUsageRecentSessions(
            filterSessionsByScopeAndRange(state.sessions, scope, range),
            limit
          )
      }
    })
  }
}
