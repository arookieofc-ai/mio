import type {
  AgentUsageBreakdownRow,
  AgentUsageScanState,
  AgentUsageSessionRow,
  AgentUsageSnapshot,
  AgentUsageSummary,
  AgentUsageTokenTotals,
  UsageDailyMetrics
} from './usage-analytics-types'

export type OpenCodeUsageScope = 'mio' | 'all'
export type OpenCodeUsageRange = '7d' | '30d' | '90d' | 'all'
export type OpenCodeUsageBreakdownKind = 'model' | 'project'

export type OpenCodeUsageScanState = AgentUsageScanState<'hasAnyOpenCodeData'>

export type OpenCodeUsageSummary = AgentUsageSummary<'hasAnyOpenCodeData'> & {
  estimatedCostUsd: number | null
  hasUnpricedModels?: boolean
  cacheWriteInputTokens?: number
}

export type OpenCodeUsageDailyPoint = AgentUsageTokenTotals &
  UsageDailyMetrics & {
    cacheWriteInputTokens?: number
  }

export type OpenCodeUsageBreakdownRow = AgentUsageBreakdownRow & {
  estimatedCostUsd: number | null
}

export type OpenCodeUsageSessionRow = AgentUsageSessionRow

export type OpenCodeUsageSnapshot = AgentUsageSnapshot<
  OpenCodeUsageScanState,
  OpenCodeUsageSummary,
  OpenCodeUsageDailyPoint,
  OpenCodeUsageBreakdownRow,
  OpenCodeUsageSessionRow
>
