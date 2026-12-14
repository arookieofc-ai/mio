export function createDefaultUsageProviderState(schemaVersion: number) {
  const processedFiles: never[] = []
  const sessions: never[] = []
  const dailyAggregates: never[] = []
  return {
    schemaVersion,
    worktreeFingerprint: null,
    processedFiles,
    sessions,
    dailyAggregates,
    scanState: {
      enabled: false,
      lastScanStartedAt: null,
      lastScanCompletedAt: null,
      lastScanError: null
    }
  }
}

export function preserveUsageTrackingPreference<State extends { scanState: { enabled: boolean } }>(
  defaults: State,
  enabled: boolean | null | undefined
): State {
  return {
    ...defaults,
    scanState: { ...defaults.scanState, enabled: enabled ?? defaults.scanState.enabled }
  }
}
