import type { MemorySnapshot } from '../../../../../shared/diagnostics/process-stats-types'
import { invokeNative, isTauriNativeHost } from '../../tauri-native-host'
import { getBrowserPlatform } from '../web-storage'

function buildEmptyMemorySnapshot(): MemorySnapshot {
  const emptyUsage = { cpu: 0, memory: 0 }
  return {
    app: { ...emptyUsage, main: emptyUsage, renderer: emptyUsage, other: emptyUsage, history: [] },
    worktrees: [],
    host: {
      totalMemory: 0,
      freeMemory: 0,
      availableMemory: 0,
      availableMemorySource: 'free-memory',
      usedMemory: 0,
      memoryUsagePercent: 0,
      cpuCoreCount: navigator.hardwareConcurrency || 1,
      loadAverage1m: 0
    },
    processMemoryMetric: getBrowserPlatform() === 'win32' ? 'working-set' : 'rss',
    totalCpu: 0,
    totalMemory: 0,
    collectedAt: Date.now()
  }
}

export function createEmptyMemorySnapshot(): MemorySnapshot | Promise<MemorySnapshot> {
  if (isTauriNativeHost()) {
    return invokeNative<MemorySnapshot>('mio_memory_snapshot').catch(() =>
      buildEmptyMemorySnapshot()
    )
  }
  return buildEmptyMemorySnapshot()
}
