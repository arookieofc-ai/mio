import type {
  TraceEventKind,
  TraceEventRecord,
  TraceListItem,
  TracePrLink,
  TraceResolutionInfo,
  TraceSnapshot
} from '../../shared/observability/trace-records'

export type UpsertTraceInput = {
  traceKey: string
  title?: string | null
  repoSlug?: string | null
  worktreePath?: string | null
  branch?: string | null
  at?: number
}

export type LinkPullRequestInput = {
  prKey: string
  traceKey: string
  prNumber: number
  provider: 'gh' | 'gl'
  repoSlug?: string | null
  url?: string | null
  title?: string | null
  headBranch?: string | null
  headSha?: string | null
  mergeCommitSha?: string | null
  state?: string | null
  at?: number
}

export type RecordTraceEventInput = {
  traceKey: string
  prKey?: string | null
  runId?: string | null
  taskId?: string | null
  sessionId?: string | null
  agent?: string | null
  model?: string | null
  kind: TraceEventKind
  at?: number
  summary: string
  payload?: Record<string, unknown>
  traceMeta?: Omit<UpsertTraceInput, 'traceKey' | 'at'>
}

export type ResolvedTraceLookup = {
  traceKey: string
  resolution: TraceResolutionInfo
}

export type TraceLedgerOperation =
  | { kind: 'upsertTrace'; input: UpsertTraceInput }
  | { kind: 'linkPullRequest'; input: LinkPullRequestInput }
  | { kind: 'recordEvent'; input: RecordTraceEventInput }
  | {
      kind: 'findPrLinkByNumber'
      prNumber: number
      options?: { provider?: 'gh' | 'gl'; repoSlug?: string }
    }
  | { kind: 'cacheMergeCommitSha'; prKey: string; sha: string }
  | { kind: 'resolveLocalQuery'; rawQuery: string; defaultRepoSlug?: string }
  | { kind: 'getTraceSnapshot'; traceKey: string; resolution: TraceResolutionInfo }
  | {
      kind: 'listTraceEvents'
      input: { traceKey: string; kind?: TraceEventKind; limit?: number; beforeId?: number }
    }
  | { kind: 'listRecentTraces'; limit?: number }

export type TraceLedgerWorkerRequest = {
  id: number
  dbPath: string
  op: TraceLedgerOperation
}

export type TraceLedgerWorkerResult =
  | null
  | TracePrLink
  | ResolvedTraceLookup
  | TraceSnapshot
  | { events: TraceEventRecord[]; nextBeforeId: number | null }
  | TraceListItem[]

export type TraceLedgerWorkerResponse =
  | { id: number; ok: true; result: TraceLedgerWorkerResult }
  | { id: number; ok: false; error: string }

export type TraceLedgerClient = {
  upsertTrace(input: UpsertTraceInput): Promise<void>
  linkPullRequest(input: LinkPullRequestInput): Promise<void>
  recordEvent(input: RecordTraceEventInput): Promise<void>
  findPrLinkByNumber(
    prNumber: number,
    options?: { provider?: 'gh' | 'gl'; repoSlug?: string }
  ): Promise<TracePrLink | null>
  cacheMergeCommitSha(prKey: string, sha: string): Promise<void>
  resolveLocalQuery(rawQuery: string, defaultRepoSlug?: string): Promise<ResolvedTraceLookup | null>
  getTraceSnapshot(traceKey: string, resolution: TraceResolutionInfo): Promise<TraceSnapshot | null>
  listTraceEvents(input: {
    traceKey: string
    kind?: TraceEventKind
    limit?: number
    beforeId?: number
  }): Promise<{ events: TraceEventRecord[]; nextBeforeId: number | null }>
  listRecentTraces(limit?: number): Promise<TraceListItem[]>
}
