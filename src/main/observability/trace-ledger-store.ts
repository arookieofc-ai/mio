import path from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type {
  TraceEventKind,
  TraceEventRecord,
  TraceListItem,
  TracePrLink,
  TraceResolutionInfo,
  TraceSnapshot
} from '../../shared/observability/trace-records'
import Database, { isSqliteAvailable } from '../sqlite/sync-database'
import { decodeTracePrLink } from './trace-ledger-projection'
import {
  findPrLinkByNumber,
  readRecentTraces,
  readTraceEventsPage,
  readTraceSnapshot,
  resolveLocalTraceQuery,
  type ResolvedTraceLookup
} from './trace-ledger-reader'
import { TRACE_LEDGER_SCHEMA_SQL } from './trace-ledger-schema'

export type { ResolvedTraceLookup } from './trace-ledger-reader'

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

export class TraceLedgerStore {
  private readonly db: Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('busy_timeout = 5000')
    this.db.pragma('auto_vacuum = INCREMENTAL')
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('synchronous = NORMAL')
    this.db.pragma('journal_size_limit = 8388608')
    this.db.exec(TRACE_LEDGER_SCHEMA_SQL)
  }

  close(): void {
    this.db.close()
  }

  upsertTrace(input: UpsertTraceInput): void {
    const key = input.traceKey.trim()
    if (!key) {
      return
    }
    const now = input.at ?? Date.now()
    this.db
      .prepare(
        `INSERT INTO observability_traces (
          trace_key, title, repo_slug, worktree_path, branch, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(trace_key) DO UPDATE SET
          title = COALESCE(excluded.title, observability_traces.title),
          repo_slug = COALESCE(excluded.repo_slug, observability_traces.repo_slug),
          worktree_path = COALESCE(excluded.worktree_path, observability_traces.worktree_path),
          branch = COALESCE(excluded.branch, observability_traces.branch),
          updated_at = MAX(observability_traces.updated_at, excluded.updated_at)`
      )
      .run(
        key,
        input.title?.trim() || null,
        input.repoSlug?.trim().toLowerCase() || null,
        input.worktreePath?.trim() || null,
        input.branch?.trim() || null,
        now,
        now
      )
  }

  linkPullRequest(input: LinkPullRequestInput): void {
    const traceKey = input.traceKey.trim()
    const prKey = input.prKey.trim()
    if (!traceKey || !prKey || !Number.isInteger(input.prNumber) || input.prNumber <= 0) {
      return
    }
    const now = input.at ?? Date.now()
    this.upsertTrace({
      traceKey,
      repoSlug: input.repoSlug,
      branch: input.headBranch,
      at: now
    })
    const prev = decodeTracePrLink(
      this.db.prepare('SELECT * FROM observability_pr_links WHERE pr_key = ?').get(prKey)
    )
    this.db
      .prepare(
        `INSERT INTO observability_pr_links (
          pr_key, trace_key, pr_number, provider, repo_slug, url, title,
          head_branch, head_sha, merge_commit_sha, state, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(pr_key) DO UPDATE SET
          trace_key = excluded.trace_key,
          repo_slug = COALESCE(excluded.repo_slug, observability_pr_links.repo_slug),
          url = COALESCE(excluded.url, observability_pr_links.url),
          title = COALESCE(excluded.title, observability_pr_links.title),
          head_branch = COALESCE(excluded.head_branch, observability_pr_links.head_branch),
          head_sha = COALESCE(excluded.head_sha, observability_pr_links.head_sha),
          merge_commit_sha = COALESCE(excluded.merge_commit_sha, observability_pr_links.merge_commit_sha),
          state = COALESCE(excluded.state, observability_pr_links.state),
          updated_at = MAX(observability_pr_links.updated_at, excluded.updated_at)`
      )
      .run(
        prKey,
        traceKey,
        input.prNumber,
        input.provider,
        input.repoSlug?.trim().toLowerCase() || null,
        input.url?.trim() || null,
        input.title?.trim() || null,
        input.headBranch?.trim() || null,
        input.headSha?.trim().toLowerCase() || null,
        input.mergeCommitSha?.trim().toLowerCase() || null,
        input.state?.trim() || null,
        now
      )
    const changed =
      !prev ||
      prev.traceKey !== traceKey ||
      (input.state && prev.state !== input.state) ||
      (input.mergeCommitSha && prev.mergeCommitSha !== input.mergeCommitSha.toLowerCase())
    if (changed) {
      this.recordEvent({
        traceKey,
        prKey,
        kind: 'pr.linked',
        at: now,
        summary: `Linked PR ${prKey}${input.state ? ` (${input.state})` : ''}`,
        payload: {
          prKey,
          prNumber: input.prNumber,
          provider: input.provider,
          ...(input.url ? { url: input.url } : {}),
          ...(input.title ? { title: input.title } : {}),
          ...(input.headSha ? { headSha: input.headSha.toLowerCase() } : {}),
          ...(input.mergeCommitSha ? { mergeCommitSha: input.mergeCommitSha.toLowerCase() } : {}),
          ...(input.state ? { state: input.state } : {})
        }
      })
    }
  }

  recordEvent(input: RecordTraceEventInput): void {
    const traceKey = input.traceKey.trim()
    if (!traceKey) {
      return
    }
    const now = input.at ?? Date.now()
    this.upsertTrace({ traceKey, ...input.traceMeta, at: now })
    this.db
      .prepare(
        `INSERT INTO observability_events (
          trace_key, pr_key, run_id, task_id, session_id, agent, model, kind, at, summary, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        traceKey,
        input.prKey?.trim() || null,
        input.runId?.trim() || null,
        input.taskId?.trim() || null,
        input.sessionId?.trim() || null,
        input.agent?.trim() || null,
        input.model?.trim() || null,
        input.kind,
        now,
        input.summary.trim().slice(0, 400),
        JSON.stringify(input.payload ?? {})
      )
  }

  findPrLinkByNumber(
    prNumber: number,
    options?: { provider?: 'gh' | 'gl'; repoSlug?: string }
  ): TracePrLink | null {
    return findPrLinkByNumber(this.db, prNumber, options)
  }

  cacheMergeCommitSha(prKey: string, sha: string): void {
    this.db
      .prepare(
        `UPDATE observability_pr_links
         SET merge_commit_sha = COALESCE(merge_commit_sha, ?)
         WHERE pr_key = ?`
      )
      .run(sha.toLowerCase(), prKey)
  }

  resolveLocalQuery(rawQuery: string, defaultRepoSlug?: string): ResolvedTraceLookup | null {
    return resolveLocalTraceQuery(this.db, rawQuery, defaultRepoSlug)
  }

  getTraceSnapshot(traceKey: string, resolution: TraceResolutionInfo): TraceSnapshot | null {
    return readTraceSnapshot(this.db, traceKey, resolution)
  }

  listTraceEvents(input: {
    traceKey: string
    kind?: TraceEventKind
    limit?: number
    beforeId?: number
  }): { events: TraceEventRecord[]; nextBeforeId: number | null } {
    return readTraceEventsPage(this.db, input)
  }

  listRecentTraces(limit = 20): TraceListItem[] {
    return readRecentTraces(this.db, limit)
  }
}

let sharedTraceStore: TraceLedgerStore | null | undefined

export function getSharedTraceLedgerStore(): TraceLedgerStore | null {
  if (sharedTraceStore !== undefined) {
    return sharedTraceStore
  }
  if (!isSqliteAvailable()) {
    sharedTraceStore = null
    return null
  }
  try {
    const dbPath = path.join(getAppEnvironment().getPath('userData'), 'observability-traces.db')
    sharedTraceStore = new TraceLedgerStore(dbPath)
  } catch {
    sharedTraceStore = null
  }
  return sharedTraceStore
}
