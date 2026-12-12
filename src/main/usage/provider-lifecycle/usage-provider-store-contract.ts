import type { AgentTokenDay } from '../reporting/token-usage/agent-token-usage'
import type { AgentTokenProvider } from '../../../shared/telemetry/schemas/telemetry-agent-token-usage-schema'
import type {
  AgentUsageScanState,
  AgentUsageSnapshot,
  AgentUsageSummary
} from '../../../shared/agent-usage/analytics/usage-analytics-types'
import type { UsageScanWorktreeRef } from './usage-provider-contract'
import type {
  UsageCacheSplitRequest,
  UsageCacheSplitResult,
  UsageSourceCacheRef
} from '../cache/usage-source-cache-file'

export type UsageSourceFileStamp = { path: string; mtimeMs: number; size: number }

export type UsageResumableFileStamp = UsageSourceFileStamp & {
  /** Absent in older caches; identifies the file that produced this projection. */
  physicalFileId?: string | null
  ctimeMs?: number
}

type UsageProviderScanState = {
  enabled: boolean
  lastScanStartedAt: number | null
  lastScanCompletedAt: number | null
  lastScanError: string | null
}

export type UsageProviderStoreState<
  SourceKey extends string,
  Source = unknown,
  Session = unknown,
  Daily = unknown
> = {
  schemaVersion: number
  worktreeFingerprint: string | null
  sessions: Session[]
  dailyAggregates: Daily[]
  scanState: UsageProviderScanState
} & Record<SourceKey, Source[]>

export type UsageProviderStoreLifecycleConfig<
  SourceKey extends string,
  State extends UsageProviderStoreState<SourceKey>,
  DataPresenceKey extends string,
  Views extends UsageReportViews
> = {
  report: UsageReportQueries<State, Views>
  logTag: string
  resolveCacheFile: () => string
  createDefaultState: () => State
  normalizeState: (state: State) => State
  parseReport?: (
    text: string,
    parsed?: State,
    integrityVerified?: boolean
  ) => State | Promise<State>
  serializeReport?: (state: State) => string
  readFallbackCache?: (path: string) => Promise<{ state: State; integrityVerified: boolean }>
  providerId?: 'claude'
  sourceKey: SourceKey
  dataPresenceKey: DataPresenceKey
  tokenUsage?: {
    provider: AgentTokenProvider
    selectDays: (state: State) => AgentTokenDay[]
  }
  scan: (
    worktrees: UsageScanWorktreeRef[],
    sourceCache: UsageSourceCacheRef
  ) => Promise<Pick<State, 'sessions' | 'dailyAggregates'>>
  splitCacheFile: (request: UsageCacheSplitRequest) => Promise<UsageCacheSplitResult>
}

export type PublicUsageProviderScanState<DataPresenceKey extends string> =
  AgentUsageScanState<DataPresenceKey>

export type UsageReportScope = AgentUsageSummary<never>['scope']
export type UsageReportRange = AgentUsageSummary<never>['range']
export type UsageReportBreakdownKind = 'model' | 'project'
export type UsageReportViews = AgentUsageSnapshot<unknown, unknown, unknown, unknown, unknown>

export type UsageReportSnapshot<DataPresenceKey extends string, Views extends UsageReportViews> = {
  [Field in keyof UsageReportViews]: Field extends 'scanState'
    ? PublicUsageProviderScanState<DataPresenceKey>
    : Views[Field]
}

type ReportArgs<State> = [state: State, scope: UsageReportScope, range: UsageReportRange]

export type UsageReportQueries<State, Views extends UsageReportViews> = {
  summary(...args: ReportArgs<State>): Views['summary']
  daily(...args: ReportArgs<State>): Views['daily']
  breakdown(
    ...args: [...ReportArgs<State>, kind: UsageReportBreakdownKind]
  ): Views['modelBreakdown']
  recentSessions(...args: [...ReportArgs<State>, limit: number]): Views['recentSessions']
  recentQueryLimit?: number
}
