import type { UsageMultiMetricDayInput } from './usage-multi-metric-model'
import type {
  ClaudeUsageDailyPoint,
  ClaudeUsageBreakdownRow,
  ClaudeUsageScanState,
  ClaudeUsageSummary
} from '../../../../shared/agent-usage/analytics/claude-usage-types'
import type {
  CodexUsageBreakdownRow,
  CodexUsageDailyPoint,
  CodexUsageScanState,
  CodexUsageSummary
} from '../../../../shared/agent-usage/analytics/codex-usage-types'
import type {
  OpenCodeUsageBreakdownRow,
  OpenCodeUsageDailyPoint,
  OpenCodeUsageScanState,
  OpenCodeUsageSummary
} from '../../../../shared/agent-usage/analytics/opencode-usage-types'
import type {
  MuseUsageBreakdownRow,
  MuseUsageDailyPoint,
  MuseUsageScanState,
  MuseUsageSummary
} from '../../../../shared/agent-usage/analytics/muse-usage-types'

export type UsageProviderId = 'claude' | 'codex' | 'opencode' | 'muse'

export type UsageProviderModelRow = {
  key: string
  label: string
  tokens: number
  estimatedCostUsd: number | null
  /** Codex marks a price inferred from a neighbouring model rather than an exact match. */
  hasInferredPricing?: boolean
}

export type UsageTotals = {
  sessions: number
  activityCount: number
  totalTokens: number
  newInputTokens: number
  outputTokens: number
  cacheTokens: number
  reasoningTokens: number
  estimatedCostUsd: number | null
  /** The provider priced some of its tokens but not all, so `estimatedCostUsd` understates the bill. */
  hasPartialCost: boolean
  activeDays: number
}

export type UsageProviderOverview = UsageTotals & {
  id: UsageProviderId
  label: string
  enabled: boolean
  isScanning: boolean
  hasData: boolean
  lastScanCompletedAt: number | null
  lastScanError: string | null
  activityLabel: 'turns' | 'events'
  topModel: string | null
  topProject: string | null
  /** Per-model rows from the same scanned snapshot; empty when the provider reports no model split. */
  models: UsageProviderModelRow[]
}

export type UsageOverviewDailyPoint = {
  day: string
  totalTokens: number
  claudeTokens: number
  codexTokens: number
  openCodeTokens: number
  museTokens: number
  intensity: 0 | 1 | 2 | 3 | 4
}

export type UsageOverviewMetricDay = UsageOverviewDailyPoint & UsageMultiMetricDayInput

export type UsageOverviewModel = UsageTotals & {
  providers: UsageProviderOverview[]
  enabledProviderCount: number
  dataProviderCount: number
  hasAnyEnabledProvider: boolean
  hasAnyData: boolean
  cacheShare: number | null
  cacheWriteTokens: number | null
  daily: UsageOverviewMetricDay[]
  bestDay: UsageOverviewDailyPoint | null
  lastUpdatedAt: number | null
}

export type UsageOverviewInput = {
  claude: {
    scanState: ClaudeUsageScanState | null
    summary: ClaudeUsageSummary | null
    daily: ClaudeUsageDailyPoint[]
    modelBreakdown?: ClaudeUsageBreakdownRow[]
  }
  codex: {
    scanState: CodexUsageScanState | null
    summary: CodexUsageSummary | null
    daily: CodexUsageDailyPoint[]
    modelBreakdown?: CodexUsageBreakdownRow[]
  }
  opencode: {
    scanState: OpenCodeUsageScanState | null
    summary: OpenCodeUsageSummary | null
    daily: OpenCodeUsageDailyPoint[]
    modelBreakdown?: OpenCodeUsageBreakdownRow[]
  }
  muse: {
    scanState: MuseUsageScanState | null
    summary: MuseUsageSummary | null
    daily: MuseUsageDailyPoint[]
    modelBreakdown?: MuseUsageBreakdownRow[]
  }
}
