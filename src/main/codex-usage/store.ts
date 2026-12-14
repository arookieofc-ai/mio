import { codexOpenCodeTokenDays } from '../usage/reporting/token-usage/agent-token-usage'
import { join } from 'node:path'
import type { CodexUsageSnapshot } from '../../shared/agent-usage/analytics/codex-usage-types'
import type { AutomationRunUsage } from '../../shared/automations/history/automation-run'
import type { UsageStoreHost } from '../usage/usage-store-host'
import type { CodexUsagePersistedState } from './types'
import type { AutomationUsageLookupInput } from './codex-automation-run-attribution'
import { CODEX_USAGE_SCHEMA_VERSION, codexUsageProvider } from './codex-usage-provider'
import { resolveCodexAutomationRunUsage } from './codex-automation-run-attribution'
import { buildRecentSessions } from './codex-usage-session-rows'
import { buildBreakdown, buildDaily, buildSummary } from './codex-usage-rollup-projections'
import { UsageReportingStore } from '../usage/provider-lifecycle/usage-reporting-store'
import { splitUsageCacheFileViaWorker } from '../usage/scan-worker/usage-scan-worker-spawn'
import {
  createDefaultUsageProviderState,
  preserveUsageTrackingPreference
} from '../usage/provider-lifecycle/create-default-usage-provider-state'

const SCHEMA_VERSION = CODEX_USAGE_SCHEMA_VERSION

const getDefaultState = (): CodexUsagePersistedState =>
  createDefaultUsageProviderState(SCHEMA_VERSION)

export function normalizePersistedState(state: CodexUsagePersistedState): CodexUsagePersistedState {
  if (state.schemaVersion !== SCHEMA_VERSION) {
    // Rebuild incompatible projections while preserving the user's tracking preference.
    return preserveUsageTrackingPreference(getDefaultState(), state.scanState?.enabled)
  }
  return {
    ...state,
    sessions: state.sessions.map((session) => ({
      ...session,
      locationModelBreakdown: session.locationModelBreakdown ?? []
    }))
  }
}

export class CodexUsageStore extends UsageReportingStore<
  'processedFiles',
  CodexUsagePersistedState,
  'hasAnyCodexData',
  CodexUsageSnapshot
> {
  constructor(host: UsageStoreHost) {
    super(host, {
      tokenUsage: {
        provider: 'codex',
        selectDays: (state) => codexOpenCodeTokenDays(state.dailyAggregates)
      },
      logTag: '[codex-usage]',
      resolveCacheFile: () => join(host.userDataPath, 'mio-codex-usage.json'),
      createDefaultState: getDefaultState,
      normalizeState: normalizePersistedState,
      sourceKey: 'processedFiles',
      dataPresenceKey: 'hasAnyCodexData',
      scan: codexUsageProvider.scan,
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
    return resolveCodexAutomationRunUsage(input, {
      getState: () => this.state,
      refresh: (force) => this.refresh(force),
      isScanning: () => this.getScanState().isScanning
    })
  }
}
