import {
  createDefaultUsageProviderState,
  preserveUsageTrackingPreference
} from '../usage/provider-lifecycle/create-default-usage-provider-state'
import { MUSE_USAGE_SCHEMA_VERSION } from './muse-usage-provider'
import { normalizeMuseUsagePersistedFiles } from './persisted-file-normalization'
import type { MuseUsagePersistedState } from './types'

export function getDefaultMuseUsageState(): MuseUsagePersistedState {
  return createDefaultUsageProviderState(MUSE_USAGE_SCHEMA_VERSION)
}

export function normalizeMuseUsageState(state: MuseUsagePersistedState): MuseUsagePersistedState {
  // Rescan incompatible caches while preserving the user's opt-in.
  if (state.schemaVersion !== MUSE_USAGE_SCHEMA_VERSION) {
    return preserveUsageTrackingPreference(getDefaultMuseUsageState(), state.scanState?.enabled)
  }
  return {
    ...state,
    processedFiles: normalizeMuseUsagePersistedFiles(state.processedFiles),
    sessions: state.sessions ?? [],
    dailyAggregates: state.dailyAggregates ?? []
  }
}
