import type {
  AgentUsageScanState,
  AgentUsageSnapshot,
  UsageDailyMetrics
} from './usage-analytics-types'

export type ClaudeUsageScope = 'mio' | 'all'
export type ClaudeUsageRange = '7d' | '30d' | '90d' | 'all'
export type ClaudeUsageBreakdownKind = 'model' | 'project'

export type ClaudeUsageScanState = AgentUsageScanState<'hasAnyClaudeData'>

type ClaudeUsageDisplayTokens = {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export type ClaudeUsageSummary = ClaudeUsageDisplayTokens & {
  scope: ClaudeUsageScope
  range: ClaudeUsageRange
  sessions: number
  turns: number
  zeroCacheReadTurns: number
  cacheReuseRate: number | null
  estimatedCostUsd: number | null
  /** A row carried a model name that has no pricing entry, so its tokens are missing from `estimatedCostUsd`. */
  hasUnpricedModels: boolean
  topModel: string | null
  topProject: string | null
  hasAnyClaudeData: boolean
}

export type ClaudeUsageDailyPoint = ClaudeUsageDisplayTokens & UsageDailyMetrics

export type ClaudeUsageBreakdownRow = ClaudeUsageDisplayTokens & {
  key: string
  label: string
  sessions: number
  turns: number
  estimatedCostUsd: number | null
}

export type ClaudeUsageSessionRow = ClaudeUsageDisplayTokens & {
  sessionId: string
  lastActiveAt: string
  durationMinutes: number
  projectLabel: string
  branch: string | null
  model: string | null
  turns: number
}

export type ClaudeUsageSnapshot = AgentUsageSnapshot<
  ClaudeUsageScanState,
  ClaudeUsageSummary,
  ClaudeUsageDailyPoint,
  ClaudeUsageBreakdownRow,
  ClaudeUsageSessionRow
>
