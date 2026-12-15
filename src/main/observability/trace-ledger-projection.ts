import {
  isTraceEventKind,
  type TraceDecisionSummary,
  type TraceEventKind,
  type TraceEventRecord,
  type TraceHoldSummary,
  type TraceListItem,
  type TracePrLink,
  type TraceRecord,
  type TraceReviewSummary,
  type TraceSessionSummary,
  type TraceTestRunSummary
} from '../../shared/observability/trace-records'

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null
}

function readString(row: Record<string, unknown>, key: string): string | null {
  const val = row[key]
  return typeof val === 'string' && val.length > 0 ? val : null
}

function readNumber(row: Record<string, unknown>, key: string): number | null {
  const val = row[key]
  return typeof val === 'number' && Number.isFinite(val) ? val : null
}

function readBoolean(row: Record<string, unknown>, key: string): boolean | null {
  const val = row[key]
  return typeof val === 'boolean' ? val : null
}

function readStringArray(row: Record<string, unknown>, key: string): string[] {
  const val = row[key]
  if (!Array.isArray(val)) {
    return []
  }
  return val.filter((item): item is string => typeof item === 'string' && item.length > 0)
}

function parsePayload(raw: string | null): Record<string, unknown> {
  if (!raw) {
    return {}
  }
  try {
    return asRecord(JSON.parse(raw)) ?? {}
  } catch {
    return {}
  }
}

export function decodeTraceRecord(raw: unknown): TraceRecord | null {
  const row = asRecord(raw)
  if (!row) {
    return null
  }
  const traceKey = readString(row, 'trace_key')
  const createdAt = readNumber(row, 'created_at')
  const updatedAt = readNumber(row, 'updated_at')
  if (!traceKey || createdAt === null || updatedAt === null) {
    return null
  }
  return {
    traceKey,
    title: readString(row, 'title'),
    repoSlug: readString(row, 'repo_slug'),
    worktreePath: readString(row, 'worktree_path'),
    branch: readString(row, 'branch'),
    createdAt,
    updatedAt
  }
}

export function decodeTraceListItem(raw: unknown): TraceListItem | null {
  const base = decodeTraceRecord(raw)
  const row = asRecord(raw)
  if (!base || !row) {
    return null
  }
  return {
    ...base,
    prCount: readNumber(row, 'pr_count') ?? 0,
    eventCount: readNumber(row, 'event_count') ?? 0
  }
}

export function decodeTracePrLink(raw: unknown): TracePrLink | null {
  const row = asRecord(raw)
  if (!row) {
    return null
  }
  const prKey = readString(row, 'pr_key')
  const traceKey = readString(row, 'trace_key')
  const prNumber = readNumber(row, 'pr_number')
  const providerRaw = readString(row, 'provider')
  const updatedAt = readNumber(row, 'updated_at')
  if (
    !prKey ||
    !traceKey ||
    prNumber === null ||
    (providerRaw !== 'gh' && providerRaw !== 'gl') ||
    updatedAt === null
  ) {
    return null
  }
  return {
    prKey,
    traceKey,
    prNumber,
    provider: providerRaw,
    repoSlug: readString(row, 'repo_slug'),
    url: readString(row, 'url'),
    title: readString(row, 'title'),
    headBranch: readString(row, 'head_branch'),
    headSha: readString(row, 'head_sha'),
    mergeCommitSha: readString(row, 'merge_commit_sha'),
    state: readString(row, 'state'),
    updatedAt
  }
}

export function decodeTraceEventRecord(raw: unknown): TraceEventRecord | null {
  const row = asRecord(raw)
  if (!row) {
    return null
  }
  const id = readNumber(row, 'id')
  const traceKey = readString(row, 'trace_key')
  const kindRaw = readString(row, 'kind')
  const at = readNumber(row, 'at')
  const summary = readString(row, 'summary') ?? ''
  if (id === null || !traceKey || !kindRaw || !isTraceEventKind(kindRaw) || at === null) {
    return null
  }
  const kind: TraceEventKind = kindRaw
  return {
    id,
    traceKey,
    prKey: readString(row, 'pr_key'),
    runId: readString(row, 'run_id'),
    taskId: readString(row, 'task_id'),
    sessionId: readString(row, 'session_id'),
    agent: readString(row, 'agent'),
    model: readString(row, 'model'),
    kind,
    at,
    summary,
    payload: parsePayload(readString(row, 'payload'))
  }
}

export function projectTraceSections(events: readonly TraceEventRecord[]): {
  sessions: TraceSessionSummary[]
  decisions: TraceDecisionSummary[]
  testRuns: TraceTestRunSummary[]
  reviews: TraceReviewSummary[]
  holds: TraceHoldSummary[]
} {
  const sessionsById = new Map<string, TraceSessionSummary>()
  const decisions: TraceDecisionSummary[] = []
  const testRuns: TraceTestRunSummary[] = []
  const reviews: TraceReviewSummary[] = []
  const holds: TraceHoldSummary[] = []

  for (const event of events) {
    const p = event.payload
    if (event.sessionId) {
      const existing = sessionsById.get(event.sessionId)
      if (!existing) {
        sessionsById.set(event.sessionId, {
          sessionId: event.sessionId,
          agent: event.agent,
          model: event.model,
          effort: readString(p, 'effort'),
          worktreePath: readString(p, 'worktreePath'),
          branch: readString(p, 'branch'),
          runId: event.runId,
          firstSeenAt: event.at,
          lastSeenAt: event.at
        })
      } else {
        existing.agent = existing.agent ?? event.agent
        existing.model = existing.model ?? event.model
        existing.effort = existing.effort ?? readString(p, 'effort')
        existing.worktreePath = existing.worktreePath ?? readString(p, 'worktreePath')
        existing.branch = existing.branch ?? readString(p, 'branch')
        existing.firstSeenAt = Math.min(existing.firstSeenAt, event.at)
        existing.lastSeenAt = Math.max(existing.lastSeenAt, event.at)
      }
    }

    if (event.kind === 'decision.recorded') {
      decisions.push({
        id: event.id,
        at: event.at,
        source: readString(p, 'source') ?? 'manual',
        decision: readString(p, 'decision') ?? event.summary,
        why: readString(p, 'why') ?? '',
        paths: readStringArray(p, 'paths'),
        agent: event.agent,
        model: event.model,
        sessionId: event.sessionId,
        runId: event.runId,
        prKey: event.prKey,
        commitSha: readString(p, 'commitSha')
      })
    } else if (event.kind === 'test.run' || event.kind === 'command.run') {
      testRuns.push({
        id: event.id,
        at: event.at,
        kind: event.kind,
        command: readString(p, 'command') ?? event.summary,
        passed: readBoolean(p, 'passed') ?? false,
        exitCode: readNumber(p, 'exitCode'),
        durationMs: readNumber(p, 'durationMs'),
        timedOut: readBoolean(p, 'timedOut') ?? false,
        round: readNumber(p, 'round'),
        nodeId: readString(p, 'nodeId'),
        errorSummary: readString(p, 'errorSummary'),
        failedCases: readStringArray(p, 'failedCases'),
        runId: event.runId
      })
    } else if (event.kind === 'review.completed') {
      reviews.push({
        id: event.id,
        at: event.at,
        verdict: readString(p, 'verdict') ?? 'inconclusive',
        reviewerEngine: readString(p, 'reviewerEngine'),
        reviewerModel: readString(p, 'reviewerModel'),
        heterogeneous: readBoolean(p, 'heterogeneous'),
        riskLevel: readString(p, 'riskLevel'),
        findingCount: readNumber(p, 'findingCount') ?? 0,
        categories: readStringArray(p, 'categories'),
        authorAgent: event.agent,
        authorModel: event.model,
        runId: event.runId
      })
    } else if (event.kind === 'hold.opened' || event.kind === 'hold.resolved') {
      holds.push({
        id: event.id,
        at: event.at,
        kind: event.kind,
        question: readString(p, 'question') ?? event.summary,
        answer: readString(p, 'answer'),
        waitMs: readNumber(p, 'waitMs'),
        nodeId: readString(p, 'nodeId'),
        runId: event.runId
      })
    }
  }

  return {
    sessions: [...sessionsById.values()],
    decisions,
    testRuns,
    reviews,
    holds
  }
}
