import type { ProcessMemoryMetric } from '../../../../../../shared/diagnostics/process-stats-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type ResourceMemoryMetricCopy = {
  columnLabel: string
  summaryLabel: string
}

export function getResourceMemoryMetricCopy(
  metric: ProcessMemoryMetric,
  t: Translate = translate
): ResourceMemoryMetricCopy {
  if (metric === 'footprint') {
    return {
      columnLabel: t('auto.components.status.bar.resource.memory.metric.memColumn', 'Mem'),
      summaryLabel: t('auto.components.status.bar.resource.memory.metric.memorySummary', 'Σ Memory')
    }
  }
  const columnLabel = metric === 'working-set' ? 'WS' : 'RSS'
  return { columnLabel, summaryLabel: `Σ ${columnLabel}` }
}

/** Tint Mio’s tracked commit share of physical RAM; missing host commit charge/limit prevents predicting system-wide paging. */
export function getCommitPressureToneClass(args: {
  privateMemory: number | undefined
  hostTotalMemory: number
}): string | null {
  const { privateMemory, hostTotalMemory } = args
  if (typeof privateMemory !== 'number' || !Number.isFinite(privateMemory)) {
    return null
  }
  if (!Number.isFinite(hostTotalMemory) || hostTotalMemory <= 0) {
    return null
  }
  // Uncapped on purpose: commit past 100% of RAM is the loudest case, not an error.
  const usedPercent = (privateMemory / hostTotalMemory) * 100
  if (usedPercent >= 80) {
    return 'text-red-500'
  }
  // Memory pressure stays neutral until 60%.
  return usedPercent >= 60 ? 'text-yellow-500' : null
}
