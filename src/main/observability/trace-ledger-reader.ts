import { parseTraceQuery, type ParsedTraceQuery } from '../../shared/observability/trace-identity'
import type {
  TraceEventKind,
  TraceEventRecord,
  TraceListItem,
  TracePrLink,
  TraceResolutionInfo,
  TraceSnapshot
} from '../../shared/observability/trace-records'
import type Database from '../sqlite/sync-database'
import {
  decodeTraceEventRecord,
  decodeTraceListItem,
  decodeTracePrLink,
  decodeTraceRecord,
  projectTraceSections
} from './trace-ledger-projection'

export type ResolvedTraceLookup = {
  traceKey: string
  resolution: TraceResolutionInfo
}

const DEFAULT_SNAPSHOT_EVENTS = 500
const DEFAULT_LOGS_LIMIT = 50
const MAX_LOGS_LIMIT = 200

export function findPrLinkByNumber(
  db: Database,
  prNumber: number,
  options?: { provider?: 'gh' | 'gl'; repoSlug?: string }
): TracePrLink | null {
  if (options?.repoSlug) {
    const row = db
      .prepare(
        `SELECT * FROM observability_pr_links
         WHERE pr_number = ? AND repo_slug = ?
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(prNumber, options.repoSlug.toLowerCase())
    const decoded = decodeTracePrLink(row)
    if (decoded) {
      return decoded
    }
  }
  const row = options?.provider
    ? db
        .prepare(
          `SELECT * FROM observability_pr_links
           WHERE pr_number = ? AND provider = ?
           ORDER BY updated_at DESC LIMIT 1`
        )
        .get(prNumber, options.provider)
    : db
        .prepare(
          `SELECT * FROM observability_pr_links
           WHERE pr_number = ?
           ORDER BY updated_at DESC LIMIT 1`
        )
        .get(prNumber)
  return decodeTracePrLink(row)
}

export function resolveLocalTraceQuery(
  db: Database,
  rawQuery: string,
  defaultRepoSlug?: string
): ResolvedTraceLookup | null {
  const parsed: ParsedTraceQuery = parseTraceQuery(rawQuery, defaultRepoSlug)
  if (parsed.kind === 'trace') {
    const exact = decodeTraceRecord(
      db.prepare('SELECT * FROM observability_traces WHERE trace_key = ?').get(parsed.traceKey)
    )
    if (exact) {
      return {
        traceKey: exact.traceKey,
        resolution: { query: rawQuery, resolvedVia: 'trace-key' }
      }
    }
    const byPrKey = decodeTracePrLink(
      db.prepare('SELECT * FROM observability_pr_links WHERE pr_key = ?').get(parsed.traceKey)
    )
    if (byPrKey) {
      return {
        traceKey: byPrKey.traceKey,
        resolution: { query: rawQuery, resolvedVia: 'pr-link', matchedPrKey: byPrKey.prKey }
      }
    }
    return null
  }

  if (parsed.kind === 'pr') {
    const link =
      (parsed.prKey
        ? decodeTracePrLink(
            db.prepare('SELECT * FROM observability_pr_links WHERE pr_key = ?').get(parsed.prKey)
          )
        : null) ??
      findPrLinkByNumber(db, parsed.prNumber, {
        provider: parsed.provider,
        repoSlug: parsed.repoSlug
      })
    return link
      ? {
          traceKey: link.traceKey,
          resolution: { query: rawQuery, resolvedVia: 'pr-link', matchedPrKey: link.prKey }
        }
      : null
  }

  if (parsed.kind === 'sha') {
    const prefix = `${parsed.sha.toLowerCase()}%`
    const link = decodeTracePrLink(
      db
        .prepare(
          `SELECT * FROM observability_pr_links
           WHERE merge_commit_sha LIKE ? OR head_sha LIKE ?
           ORDER BY updated_at DESC LIMIT 1`
        )
        .get(prefix, prefix)
    )
    return link
      ? {
          traceKey: link.traceKey,
          resolution: {
            query: rawQuery,
            resolvedVia: 'sha-index',
            matchedPrKey: link.prKey,
            matchedCommitSha: parsed.sha
          }
        }
      : null
  }

  const suffix = `%#${parsed.number}`
  const traceRow = decodeTraceRecord(
    db
      .prepare(
        `SELECT * FROM observability_traces
         WHERE trace_key LIKE ?
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(suffix)
  )
  if (traceRow) {
    return {
      traceKey: traceRow.traceKey,
      resolution: { query: rawQuery, resolvedVia: 'issue-number' }
    }
  }
  const prLink = findPrLinkByNumber(db, parsed.number, { repoSlug: parsed.repoSlug })
  return prLink
    ? {
        traceKey: prLink.traceKey,
        resolution: { query: rawQuery, resolvedVia: 'pr-link', matchedPrKey: prLink.prKey }
      }
    : null
}

export function readTraceSnapshot(
  db: Database,
  traceKey: string,
  resolution: TraceResolutionInfo
): TraceSnapshot | null {
  const trace = decodeTraceRecord(
    db.prepare('SELECT * FROM observability_traces WHERE trace_key = ?').get(traceKey)
  )
  if (!trace) {
    return null
  }
  const pullRequests = db
    .prepare('SELECT * FROM observability_pr_links WHERE trace_key = ? ORDER BY updated_at DESC')
    .all(traceKey)
    .map(decodeTracePrLink)
    .filter((item): item is TracePrLink => item !== null)
  const countRow = db
    .prepare('SELECT COUNT(*) AS count FROM observability_events WHERE trace_key = ?')
    .get(traceKey)
  const totalEvents =
    typeof countRow === 'object' &&
    countRow !== null &&
    'count' in countRow &&
    typeof countRow.count === 'number'
      ? countRow.count
      : 0
  const events = db
    .prepare(
      `SELECT * FROM observability_events
       WHERE trace_key = ?
       ORDER BY at ASC, id ASC
       LIMIT ?`
    )
    .all(traceKey, DEFAULT_SNAPSHOT_EVENTS)
    .map(decodeTraceEventRecord)
    .filter((item): item is TraceEventRecord => item !== null)
  const sections = projectTraceSections(events)
  return {
    resolution,
    trace,
    pullRequests,
    ...sections,
    totalEvents
  }
}

export function readTraceEventsPage(
  db: Database,
  input: {
    traceKey: string
    kind?: TraceEventKind
    limit?: number
    beforeId?: number
  }
): { events: TraceEventRecord[]; nextBeforeId: number | null } {
  const limit = Math.min(Math.max(1, input.limit ?? DEFAULT_LOGS_LIMIT), MAX_LOGS_LIMIT)
  const beforeId = input.beforeId ?? Number.MAX_SAFE_INTEGER
  const rows = input.kind
    ? db
        .prepare(
          `SELECT * FROM observability_events
           WHERE trace_key = ? AND kind = ? AND id < ?
           ORDER BY id DESC LIMIT ?`
        )
        .all(input.traceKey, input.kind, beforeId, limit + 1)
    : db
        .prepare(
          `SELECT * FROM observability_events
           WHERE trace_key = ? AND id < ?
           ORDER BY id DESC LIMIT ?`
        )
        .all(input.traceKey, beforeId, limit + 1)
  const decoded = rows
    .slice(0, limit)
    .map(decodeTraceEventRecord)
    .filter((item): item is TraceEventRecord => item !== null)
  const nextBeforeId = rows.length > limit ? (decoded.at(-1)?.id ?? null) : null
  return { events: decoded, nextBeforeId }
}

export function readRecentTraces(db: Database, limit = 20): TraceListItem[] {
  const capped = Math.min(Math.max(1, limit), 100)
  return db
    .prepare(
      `SELECT t.*,
        (SELECT COUNT(*) FROM observability_pr_links p WHERE p.trace_key = t.trace_key) AS pr_count,
        (SELECT COUNT(*) FROM observability_events e WHERE e.trace_key = t.trace_key) AS event_count
       FROM observability_traces t
       ORDER BY t.updated_at DESC
       LIMIT ?`
    )
    .all(capped)
    .map(decodeTraceListItem)
    .filter((item): item is TraceListItem => item !== null)
}
