export const TRACE_EVENT_KINDS = [
  'session.linked',
  'command.run',
  'test.run',
  'decision.recorded',
  'review.completed',
  'hold.opened',
  'hold.resolved',
  'pr.linked'
] as const

export type TraceEventKind = (typeof TRACE_EVENT_KINDS)[number]

export function isTraceEventKind(value: string): value is TraceEventKind {
  return TRACE_EVENT_KINDS.some((entry) => entry === value)
}

export type TraceRecord = {
  traceKey: string
  title: string | null
  repoSlug: string | null
  worktreePath: string | null
  branch: string | null
  createdAt: number
  updatedAt: number
}

export type TracePrLink = {
  prKey: string
  traceKey: string
  prNumber: number
  provider: 'gh' | 'gl'
  repoSlug: string | null
  url: string | null
  title: string | null
  headBranch: string | null
  headSha: string | null
  mergeCommitSha: string | null
  state: string | null
  updatedAt: number
}

export type TraceEventRecord = {
  id: number
  traceKey: string
  prKey: string | null
  runId: string | null
  taskId: string | null
  sessionId: string | null
  agent: string | null
  model: string | null
  kind: TraceEventKind
  at: number
  summary: string
  payload: Record<string, unknown>
}

export type TraceSessionSummary = {
  sessionId: string
  agent: string | null
  model: string | null
  effort: string | null
  worktreePath: string | null
  branch: string | null
  runId: string | null
  firstSeenAt: number
  lastSeenAt: number
}

export type TraceDecisionSummary = {
  id: number
  at: number
  source: string
  decision: string
  why: string
  paths: string[]
  agent: string | null
  model: string | null
  sessionId: string | null
  runId: string | null
  prKey: string | null
  commitSha: string | null
}

export type TraceTestRunSummary = {
  id: number
  at: number
  kind: 'test.run' | 'command.run'
  command: string
  passed: boolean
  exitCode: number | null
  durationMs: number | null
  timedOut: boolean
  round: number | null
  nodeId: string | null
  errorSummary: string | null
  failedCases: string[]
  runId: string | null
}

export type TraceReviewSummary = {
  id: number
  at: number
  verdict: string
  reviewerEngine: string | null
  reviewerModel: string | null
  heterogeneous: boolean | null
  riskLevel: string | null
  findingCount: number
  categories: string[]
  authorAgent: string | null
  authorModel: string | null
  runId: string | null
}

export type TraceHoldSummary = {
  id: number
  at: number
  kind: 'hold.opened' | 'hold.resolved'
  question: string
  answer: string | null
  waitMs: number | null
  nodeId: string | null
  runId: string | null
}

export type TraceResolutionInfo = {
  query: string
  resolvedVia: 'trace-key' | 'pr-link' | 'sha-index' | 'commit-subject-pr' | 'issue-number'
  matchedPrKey?: string
  matchedCommitSha?: string
  commitSubject?: string
}

export type TraceSnapshot = {
  resolution: TraceResolutionInfo
  trace: TraceRecord
  pullRequests: TracePrLink[]
  sessions: TraceSessionSummary[]
  decisions: TraceDecisionSummary[]
  testRuns: TraceTestRunSummary[]
  reviews: TraceReviewSummary[]
  holds: TraceHoldSummary[]
  totalEvents: number
}

export type TraceLogsResult = {
  resolution: TraceResolutionInfo
  traceKey: string
  events: TraceEventRecord[]
  nextBeforeId: number | null
}

export type TraceListItem = TraceRecord & {
  prCount: number
  eventCount: number
}

const FAILED_TEST_PATTERNS: readonly RegExp[] = [
  /^\s*(?:FAIL|\u00d7|\u2715|\u2717)\s+(.{3,160})$/,
  /^\s*FAILED\s+([^\s]+::[^\s]+)/,
  /^\s*---\s+FAIL:\s+([^\s(]+)/
]

/** Extract up to 10 failing test names from common runner outputs (vitest, jest, pytest, go test). */
export function extractFailedTestCases(output: string): string[] {
  if (!output.trim()) {
    return []
  }
  const found: string[] = []
  const seen = new Set<string>()
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    for (const pattern of FAILED_TEST_PATTERNS) {
      const match = pattern.exec(line)
      const label = match?.[1]?.trim()
      if (label && !seen.has(label)) {
        seen.add(label)
        found.push(label.slice(0, 160))
        if (found.length >= 10) {
          return found
        }
      }
    }
  }
  return found
}
