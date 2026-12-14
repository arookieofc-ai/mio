import {
  createDefaultUsageProviderState,
  preserveUsageTrackingPreference
} from '../usage/provider-lifecycle/create-default-usage-provider-state'
import type { OpenCodeUsagePersistedState } from './types'
import { OPENCODE_USAGE_SCHEMA_VERSION } from './opencode-usage-provider'
import {
  normalizeDailyAggregateCost,
  normalizeOpenCodeUsagePersistedDatabases,
  normalizeSessionCost
} from './persisted-database-normalization'

const SCHEMA_VERSION = OPENCODE_USAGE_SCHEMA_VERSION

export function getDefaultState(): OpenCodeUsagePersistedState {
  const {
    schemaVersion,
    worktreeFingerprint,
    processedFiles: processedDatabases,
    ...report
  } = createDefaultUsageProviderState(SCHEMA_VERSION)
  return { schemaVersion, worktreeFingerprint, processedDatabases, ...report }
}

export function normalizePersistedState(
  state: OpenCodeUsagePersistedState
): OpenCodeUsagePersistedState {
  if (state.schemaVersion !== SCHEMA_VERSION) {
    return preserveUsageTrackingPreference(getDefaultState(), state.scanState?.enabled)
  }
  return {
    ...state,
    processedDatabases: normalizeOpenCodeUsagePersistedDatabases(state.processedDatabases),
    sessions: state.sessions.map(normalizeSessionCost),
    dailyAggregates: state.dailyAggregates.map(normalizeDailyAggregateCost)
  }
}
