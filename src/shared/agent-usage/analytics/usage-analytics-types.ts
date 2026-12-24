export type AgentUsageTokenTotals = {
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
  reasoningOutputTokens: number
  totalTokens: number
}

export type UsageDailyModel = {
  model: string | null
  tokens: number
  estimatedCostUsd: number | null
  hasInferredPricing?: boolean
}

export type UsageDailyMetrics = {
  day: string
  /** Older hosts only report token counts per day. */
  activityCount?: number
  estimatedCostUsd?: number | null
  hasUnpricedModels?: boolean
  /** Each session counts once, on its last active day, matching the report date filter. */
  sessions?: number
  models?: UsageDailyModel[]
}

export type AgentUsageSummary<DataPresenceKey extends string> = AgentUsageTokenTotals & {
  scope: 'mio' | 'all'
  range: '7d' | '30d' | '90d' | 'all'
  sessions: number
  events: number
  topModel: string | null
  topProject: string | null
} & Record<DataPresenceKey, boolean>

export type AgentUsageBreakdownRow = AgentUsageTokenTotals & {
  key: string
  label: string
  sessions: number
  events: number
}

export type AgentUsageSessionRow = AgentUsageTokenTotals & {
  sessionId: string
  lastActiveAt: string
  durationMinutes: number
  projectLabel: string
  model: string | null
  events: number
}

export type AgentUsageScanState<DataPresenceKey extends string> = {
  enabled: boolean
  isScanning: boolean
  lastScanStartedAt: number | null
  lastScanCompletedAt: number | null
  lastScanError: string | null
} & Record<DataPresenceKey, boolean>

export type AgentUsageSnapshot<ScanState, Summary, DailyPoint, BreakdownRow, SessionRow> = {
  scanState: ScanState
  summary: Summary
  daily: DailyPoint[]
  modelBreakdown: BreakdownRow[]
  projectBreakdown: BreakdownRow[]
  recentSessions: SessionRow[]
}
