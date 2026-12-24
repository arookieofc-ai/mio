import type {
  AgentUsageBreakdownRow,
  AgentUsageScanState,
  AgentUsageSessionRow,
  AgentUsageSnapshot,
  AgentUsageSummary,
  AgentUsageTokenTotals,
  UsageDailyMetrics
} from './usage-analytics-types'

export type CodexUsageScope = 'mio' | 'all'
export type CodexUsageRange = '7d' | '30d' | '90d' | 'all'
export type CodexUsageBreakdownKind = 'model' | 'project'

export type CodexUsageScanState = AgentUsageScanState<'hasAnyCodexData'>

export type CodexUsageSummary = AgentUsageSummary<'hasAnyCodexData'> & {
  estimatedCostUsd: number | null
  /** A row carried a model name that `MODEL_PRICING` has no entry for, so its tokens are missing from `estimatedCostUsd`. */
  hasUnpricedModels: boolean
}

export type CodexUsageDailyPoint = AgentUsageTokenTotals & UsageDailyMetrics

export type CodexUsageBreakdownRow = AgentUsageBreakdownRow & {
  estimatedCostUsd: number | null
  hasInferredPricing: boolean
}

export type CodexUsageSessionRow = AgentUsageSessionRow & { hasInferredPricing: boolean }

export type CodexUsageSnapshot = AgentUsageSnapshot<
  CodexUsageScanState,
  CodexUsageSummary,
  CodexUsageDailyPoint,
  CodexUsageBreakdownRow,
  CodexUsageSessionRow
>
