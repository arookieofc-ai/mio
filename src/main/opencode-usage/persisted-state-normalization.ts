import {
  createDefaultUsageProviderState,
  preserveUsageTrackingPreference
} from '../usage/provider-lifecycle/create-default-usage-provider-state'
import type { OpenCodeUsagePersistedState } from './types'
import {
  normalizeDailyAggregateCost,
  normalizeOpenCodeUsagePersistedDatabases,
  normalizeSessionCost
} from './persisted-database-normalization'

// Invalidate older caches: merge migrated rows per column, normalize input, preserve cache writes and
// fall back to the latest assistant model for sessions without session.model.
const SCHEMA_VERSION = 8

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
