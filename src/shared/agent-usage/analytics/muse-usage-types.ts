import type {
  AgentUsageBreakdownRow,
  AgentUsageScanState,
  AgentUsageSessionRow,
  AgentUsageSnapshot,
  AgentUsageSummary,
  AgentUsageTokenTotals,
  UsageDailyMetrics
} from './usage-analytics-types'

export type MuseUsageScope = 'mio' | 'all'
export type MuseUsageRange = '7d' | '30d' | '90d' | 'all'
export type MuseUsageBreakdownKind = 'model' | 'project'

export type MuseUsageScanState = AgentUsageScanState<'hasAnyMuseData'>

export type MuseUsageSummary = AgentUsageSummary<'hasAnyMuseData'>

export type MuseUsageDailyPoint = AgentUsageTokenTotals & UsageDailyMetrics

export type MuseUsageBreakdownRow = AgentUsageBreakdownRow

export type MuseUsageSessionRow = AgentUsageSessionRow

export type MuseUsageSnapshot = AgentUsageSnapshot<
  MuseUsageScanState,
  MuseUsageSummary,
  MuseUsageDailyPoint,
  MuseUsageBreakdownRow,
  MuseUsageSessionRow
>
