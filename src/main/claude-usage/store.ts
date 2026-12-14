import { claudeTokenDays } from '../usage/reporting/token-usage/agent-token-usage'
import { join } from 'node:path'
import type { ClaudeUsageSnapshot } from '../../shared/agent-usage/analytics/claude-usage-types'
import type { AutomationRunUsage } from '../../shared/automations/history/automation-run'
import type { UsageStoreHost } from '../usage/usage-store-host'
import type { ClaudeUsagePersistedState } from './types'
import {
  scanClaudeUsageFilesViaWorker,
  splitUsageCacheFileViaWorker
} from '../usage/scan-worker/usage-scan-worker-spawn'
import { UsageReportingStore } from '../usage/provider-lifecycle/usage-reporting-store'
import { buildBreakdown, buildDaily, buildSummary } from './claude-usage-report-aggregation'
import { buildRecentSessions } from './claude-usage-session-rows'
import type { AutomationUsageLookupInput } from './claude-usage-automation-attribution'
import { resolveAutomationRunUsage } from './claude-usage-automation-attribution'
import {
  parseClaudeUsageReport,
  readClaudeUsageReportFile,
  serializeClaudeUsageReport
} from './persisted-usage-report'
import {
  createDefaultUsageProviderState,
  preserveUsageTrackingPreference
} from '../usage/provider-lifecycle/create-default-usage-provider-state'

// Pre-v6 totals lack stable fork ownership or the 1-hour cache-write split and must be rescanned.
// v7 stores protected column checkpoints on the worker and a separately protected report.
const SCHEMA_VERSION = 7

const getDefaultState = (): ClaudeUsagePersistedState =>
  createDefaultUsageProviderState(SCHEMA_VERSION)

function normalizePersistedState(state: ClaudeUsagePersistedState): ClaudeUsagePersistedState {
  if (state.schemaVersion === 6 || state.schemaVersion === SCHEMA_VERSION) {
    return state
  }
  // Scanner changes invalidate totals, but preserving enabled keeps existing tracking on.
  return preserveUsageTrackingPreference(getDefaultState(), state.scanState.enabled)
}

export class ClaudeUsageStore extends UsageReportingStore<
  'processedFiles',
  ClaudeUsagePersistedState,
  'hasAnyClaudeData',
  ClaudeUsageSnapshot
> {
  constructor(host: UsageStoreHost) {
    super(host, {
      tokenUsage: {
        provider: 'claude',
        selectDays: (state) => claudeTokenDays(state.dailyAggregates)
      },
      logTag: '[claude-usage]',
      resolveCacheFile: () => join(host.userDataPath, 'mio-claude-usage.json'),
      createDefaultState: getDefaultState,
      normalizeState: normalizePersistedState,
      parseReport: parseClaudeUsageReport,
      readFallbackCache: readClaudeUsageReportFile,
      serializeReport: serializeClaudeUsageReport,
      providerId: 'claude',
      sourceKey: 'processedFiles',
      dataPresenceKey: 'hasAnyClaudeData',
      scan: async (worktrees, sourceCache) => {
        const profileDirs = await host.claudeProfileDirs()
        host.signal.throwIfAborted()
        return scanClaudeUsageFilesViaWorker(worktrees, sourceCache, profileDirs)
      },
      splitCacheFile: splitUsageCacheFileViaWorker,
      report: {
        summary: buildSummary,
        daily: buildDaily,
        breakdown: buildBreakdown,
        recentSessions: buildRecentSessions,
        recentQueryLimit: 12
      }
    })
  }

  async getAutomationRunUsage(input: AutomationUsageLookupInput): Promise<AutomationRunUsage> {
    await this.whenLoaded()
    return resolveAutomationRunUsage(input, {
      getState: () => this.state,
      refresh: (force) => this.refresh(force),
      isScanning: () => this.getScanState().isScanning
    })
  }
}
