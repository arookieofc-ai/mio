import type {
  UsageProviderStoreState,
  UsageResumableFileStamp
} from '../usage/provider-lifecycle/usage-provider-store-contract'
import type { UsageEventAttribution } from '../usage/worktree-attribution/usage-event-attribution'
import type { CodexUsageRawUsage } from './codex-usage-token-delta'
import type { AgentUsageTokenTotals } from '../../shared/agent-usage/analytics/usage-analytics-types'
import type {
  UsageDailyAggregate,
  UsageLocationBreakdown,
  UsageLocationModelBreakdown,
  UsageModelBreakdown,
  UsageSession
} from '../usage/rollups/usage-rollup-records'

/** Store long-context subsets as counts so pricing changes can reprice history without rescanning. */
export type CodexLongContextTokens = {
  longContextInputTokens: number
  longContextCachedInputTokens: number
  longContextOutputTokens: number
}

export type CodexUsageProcessedFile = UsageResumableFileStamp

export type CodexUsageParseResumeState = {
  /** Offset after the last newline; partial trailing rows must be read again. */
  parsedBytes: number
  /** Digest before parsedBytes; headDigest also detects rewrites that preserve this boundary. */
  boundaryDigest: string
  /** Detects leading-record rewrites that preserve the boundary window. */
  headDigest: string
  /** dev:ino or null; inode reuse means this alone cannot detect rotation. */
  physicalFileId: string | null
  sessionId: string
  sessionCwd: string | null
  currentCwd: string | null
  currentModel: string | null
  currentTurnId?: string | null
  previousTotals: CodexUsageRawUsage | null
}

export type CodexUsageMetric = CodexLongContextTokens & { hasInferredPricing: boolean }

export type CodexUsageLocationBreakdown = UsageLocationBreakdown<CodexUsageMetric>

export type CodexUsageModelBreakdown = UsageModelBreakdown<CodexUsageMetric>

export type CodexUsageLocationModelBreakdown = UsageLocationModelBreakdown<CodexUsageMetric>

export type CodexUsageSession = UsageSession<CodexUsageMetric>

export type CodexUsageDailyAggregate = UsageDailyAggregate<CodexUsageMetric>

export type CodexUsagePersistedFile = CodexUsageProcessedFile & {
  sessions: CodexUsageSession[]
  dailyAggregates: CodexUsageDailyAggregate[]
  /** Persisted ownership prevents forked copies from counting the same usage record twice. */
  ownedEventKeys: string[]
  /** Reparse these deferred claims if another file releases their ownership. */
  hasDeferredClaims: boolean
  /** Absent in older caches; null disables parsing from a saved checkpoint. */
  parseResumeState?: CodexUsageParseResumeState | null
}

export type CodexUsagePersistedState = UsageProviderStoreState<
  'processedFiles',
  CodexUsagePersistedFile,
  CodexUsageSession,
  CodexUsageDailyAggregate
>

export type CodexUsageParsedEvent = AgentUsageTokenTotals &
  CodexUsageMetric & {
    sessionId: string
    timestamp: string
    /** Timestamp and usage tuples, excluding session IDs that forks rewrite. */
    eventKey: string
    model: string | null
    cwd: string | null
  }

export type CodexUsageAttributedEvent = CodexUsageParsedEvent & UsageEventAttribution
