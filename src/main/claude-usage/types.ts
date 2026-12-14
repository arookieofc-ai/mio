import type {
  UsageProviderStoreState,
  UsageResumableFileStamp
} from '../usage/provider-lifecycle/usage-provider-store-contract'
import type { UsageEventAttribution } from '../usage/worktree-attribution/usage-event-attribution'
export type ClaudeUsageProcessedFile = UsageResumableFileStamp & { lineCount: number }

export type ClaudeUsageLocationBreakdown = ClaudeUsageTokenTotals & {
  locationKey: string
  projectLabel: string
  repoId: string | null
  worktreeId: string | null
  turnCount: number
  /** Subset from requests over the model's long-context threshold. */
  longContext?: ClaudeUsageTokenTotals
}

export type ClaudeUsageSession = {
  sessionId: string
  firstTimestamp: string
  lastTimestamp: string
  model: string | null
  lastCwd: string | null
  lastGitBranch: string | null
  primaryWorktreeId: string | null
  primaryRepoId: string | null
  turnCount: number
  totalInputTokens: number
  totalOutputTokens: number
  totalCacheReadTokens: number
  totalCacheWriteTokens: number
  totalCacheWrite1hTokens: number
  locationBreakdown: ClaudeUsageLocationBreakdown[]
}

export type ClaudeUsageDailyAggregate = ClaudeUsageTokenTotals & {
  day: string
  model: string | null
  projectKey: string
  projectLabel: string
  repoId: string | null
  worktreeId: string | null
  turnCount: number
  zeroCacheReadTurnCount: number
  /** Subset from requests over the model's long-context threshold. */
  longContext?: ClaudeUsageTokenTotals
}

export type ClaudeUsagePersistedState = UsageProviderStoreState<
  'processedFiles',
  ClaudeUsagePersistedFile,
  ClaudeUsageSession,
  ClaudeUsageDailyAggregate
> & { usageIntegrity?: string }

export type ClaudeUsagePersistedFile = ClaudeUsageProcessedFile & {
  sessions: ClaudeUsageSession[]
  dailyAggregates: ClaudeUsageDailyAggregate[]
  /** Exclusive turn ownership across files, using message/request IDs or message-ID/UUID fallbacks. */
  ownedDedupeKeys: string[]
  /** Contains turns claimed by another file; reparse if that owner disappears. */
  hasDeferredClaims: boolean
  parseResumeState?: ClaudeUsageParseResumeState | null
  /** Reparse if this differs from CLAUDE_USAGE_PROJECTION_VERSION. */
  projectionVersion?: number
}

export type ClaudeUsageParsedTurn = {
  sessionId: string
  timestamp: string
  model: string | null
  cwd: string | null
  gitBranch: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** 1-hour-TTL subset of `cacheWriteTokens`; billed at 2x base input. */
  cacheWrite1hTokens: number
}

export type ClaudeUsageAttributedTurn = ClaudeUsageParsedTurn & UsageEventAttribution
import type { JsonlFileCheckpoint } from '../usage/source-input/jsonl/jsonl-file-checkpoint'

export type ClaudeUsageTokenTotals = Pick<
  ClaudeUsageParsedTurn,
  'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens' | 'cacheWrite1hTokens'
>

export type ClaudeUsageTurnProjection = {
  sessionId: string
  day: string
  model: string | null
  projectKey: string
}

export type ClaudeUsageTokenMaxima = [
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number,
  cacheWriteTokens: number,
  cacheWrite1hTokens: number,
  projectionIndex: number | null
]

export type ClaudeUsageParseResumeState = JsonlFileCheckpoint & {
  lineCount: number
  ownedTokenMaxima: ClaudeUsageTokenMaxima[]
  projections: ClaudeUsageTurnProjection[]
  encounterOrder: { sessionId: string; projectKeys: string[] }[]
  projectionIntegrity?: string
}
