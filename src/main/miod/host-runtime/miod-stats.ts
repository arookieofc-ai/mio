import { feedAgentSessionStats, type AgentStatusSource } from '../../stats/agent-session-stats-feed'
import { initStatsPath, StatsCollector } from '../../stats/collector'
import type { BackendServiceCleanup } from '../../backend/service-composition'
import { isGuiIsolationMode } from './miod-gui-isolation'

export function startMiodStats(
  userDataPath: string,
  hooks: AgentStatusSource,
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): StatsCollector {
  if (isGuiIsolationMode()) {
    return new StatsCollector()
  }
  initStatsPath(userDataPath)
  const stats = new StatsCollector()
  // Reverse cleanup order stops feeds/RPC before the final stats flush.
  registerCleanup(() => stats.flushAsync())
  registerCleanup(feedAgentSessionStats(stats, hooks))
  return stats
}
