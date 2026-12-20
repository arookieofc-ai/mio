import { closeSync, openSync, writeSync } from 'node:fs'
import type Database from '../../sqlite/sync-database'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalCursor } from '../../../shared/agent-session/journal/agent-session-journal-identity'
import type {
  JournalContinuationBoundary,
  JournalContinuationSpill,
  JournalContinuationContext,
  JournalContinuedPayload
} from './journal-reads'
import { journalContextEpoch } from './context-epochs/journal-context-epoch'
import type { SqliteBindings, SqliteRow } from '../../sqlite/sqlite-statement'
import { readJournalStoredRow } from './journal-stored-output-rows'

const PAGE = 256
// Rows under this size carry their whole text; a larger tool output or patch streams in byte chunks.
const CONTINUED_ROW_BYTES = 64 * 1024
const CONTINUED_TEXT_BYTES = 32 * 1024
// Byte slices pass NUL; a character cut at either edge only blurs the summary's excerpt.
const EXCERPT_BYTES = 8 * 1024
const SPILL_WRITE_BYTES = 8 * 1024 * 1024

/**
 * Built in SQLite, so neither the reader nor main holds a large text: a continued field keeps only
 * its start and end as an excerpt for the short hand-off summary, and is marked continued. The
 * subquery isn't flattened, so each text is extracted once.
 */
const EXPORT_PAYLOAD = `CASE WHEN octet_length(payload_json)<=${CONTINUED_ROW_BYTES} THEN payload_json
  ELSE (SELECT CASE ${(['output', 'patch'] as const)
    .map(
      (field) => `WHEN octet_length(${field})>${CONTINUED_TEXT_BYTES}
      THEN json_set(p,'$.body.${field}.head',
        CAST(substr(CAST(${field} AS BLOB),1,${EXCERPT_BYTES}) AS TEXT)||char(10)||'…'||char(10)||
          CAST(substr(CAST(${field} AS BLOB),-${EXCERPT_BYTES}) AS TEXT),
        '$.body.${field}.continued',octet_length(${field}))`
    )
    .join(' ')} ELSE p END
    FROM (SELECT payload_json AS p,
      json_extract(payload_json,'$.body.output.head') AS output,
      json_extract(payload_json,'$.body.patch.head') AS patch LIMIT 1)) END`

/** The logical cursor of the ready head that owns this epoch; an unready or retired head has none. */
export function journalDomainContextHead(
  db: Database.Database,
  target: { sessionId: string; epoch: string }
): AgentJournalCursor {
  const head = db
    .prepare(`SELECT epoch, last_sequence, context_boundary FROM journal_chat_state
    WHERE session_id=?`)
    .get(target.sessionId)
  if (head?.epoch === null || head?.epoch === undefined || String(head.epoch) !== target.epoch) {
    throw new Error('journal item read targets a chat epoch that is not current')
  }
  return {
    epoch: journalContextEpoch(target.epoch, Number(head.context_boundary)),
    sequence: Number(head.last_sequence)
  }
}

/** Where the next export page starts: items in visible order, then the chat's sends. */
type JournalContinuationFrom = { part: 'items' | 'sends'; after: SqliteBindings }

type JournalContinuationPage = Omit<JournalContinuationContext, 'cursor'> & {
  next: JournalContinuationFrom | null
}

export type JournalContinuationRead =
  | { kind: 'continuation-context'; boundary?: JournalContinuationBoundary }
  | { kind: 'continuation-spill'; spill: JournalContinuationSpill }

export type JournalContinuationReadResult =
  | { kind: 'continuation-context'; context: JournalContinuationContext }
  | { kind: 'continuation-spill'; bytes: number | null }

export function readJournalDomainContinuation(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  operation: JournalContinuationRead
): JournalContinuationReadResult {
  return operation.kind === 'continuation-context'
    ? {
        kind: 'continuation-context',
        context: readJournalDomainContinuationContext(db, target, operation.boundary)
      }
    : spillJournalDomainContinuation(db, target, operation.spill)
}

/**
 * An explicit export, one reader snapshot answered in one reply, so the reply limit bounds the
 * whole context; a large tool output or patch counts only as its excerpt.
 */
function readJournalDomainContinuationContext(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  boundary?: JournalContinuationBoundary
): JournalContinuationContext {
  const items: AgentJournalRenderItem[] = []
  const submissions: JournalContinuationContext['submissions'][number][] = []
  const continued: JournalContinuedPayload[] = []
  // One snapshot: the head and clear boundary hold for every page.
  const cursor = journalDomainContextHead(db, target)
  const clear = Number(
    db
      .prepare(`SELECT MAX(sequence) AS sequence FROM journal_items INDEXED BY journal_items_context_clear
      WHERE session_id=? AND epoch=? AND hidden=0 AND context_clear=1`)
      .get(target.sessionId, target.epoch)?.sequence ?? 0
  )
  if (boundary) {
    return readHandoffContext(db, target, cursor, clear, boundary)
  }
  const read = (from?: JournalContinuationFrom) =>
    readJournalDomainContinuationPage(db, target, clear, from)
  let page = read()
  for (;;) {
    for (const part of page.continued) {
      continued.push({ ...part, index: part.index + items.length })
    }
    items.push(...page.items)
    submissions.push(...page.submissions)
    if (!page.next) {
      return { cursor, items, submissions, continued }
    }
    page = read(page.next)
  }
}

// Read only accepted messages since the last clear. Queued and rejected sends are never instructions.
function readHandoffContext(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  cursor: AgentJournalCursor,
  clear: number,
  boundary: JournalContinuationBoundary
): JournalContinuationContext {
  const prefix = [target.sessionId, target.epoch] as const
  const items: AgentJournalRenderItem[] = []
  const submissions: JournalContinuationContext['submissions'][number][] = []
  const context = { cursor, items, submissions, continued: [] }
  if (boundary.checkConsumedAtOrAfterFence !== undefined) {
    const accepted = db
      .prepare(`SELECT 1 FROM journal_submission_attempts
      WHERE session_id=? AND epoch=? AND current=1 AND dispatch_state='accepted'
        AND accepted_sequence>? AND message_id<>? AND json_extract(payload_json,'$.fence')>=?
      LIMIT 1`)
      .get(...prefix, clear, boundary.excludeSubmission, boundary.checkConsumedAtOrAfterFence)
    return { ...context, handoffAlreadyConsumed: !!accepted }
  }
  const where = `FROM journal_items AS i INDEXED BY journal_items_visible_position
    LEFT JOIN journal_submission_attempts AS s
      ON s.session_id=i.session_id AND s.epoch=i.epoch AND s.item_id=i.item_id AND s.current=1
    WHERE i.session_id=? AND i.epoch=? AND i.hidden=0 AND i.sequence>? AND i.owner_fence<?
      AND i.root=1 AND i.kind='message' AND i.message_role IN ('assistant','user')
      AND json_type(i.payload_json,'$.body.command') IS NULL
      AND (s.message_id IS NULL OR (s.dispatch_state='accepted' AND s.message_id<>?))
    ORDER BY i.sequence DESC, i.sequence_index DESC, i.ordinal DESC`
  const args = [...prefix, clear, boundary.beforeFence, boundary.excludeSubmission]
  if (boundary.checkHistoryOnly) {
    const has = db.prepare(`SELECT 1 ${where} LIMIT 1`).get(...args)
    return { ...context, hasConversationHistory: !!has }
  }
  const read = db.prepare(`SELECT i.payload_json, i.output_blob, s.payload_json AS submission
    ${where} LIMIT ?`)
  let remaining = boundary.maxReplyBytes ?? 128 * 1024
  for (const row of read.iterate(...args, boundary.maxScanRows ?? PAGE)) {
    const item = readJournalStoredRow(db, prefix, row)
    const bytes =
      Buffer.byteLength(JSON.stringify(item)) + Buffer.byteLength(String(row.submission ?? ''))
    if (bytes > remaining && items.length > 0) {
      break
    }
    remaining -= bytes
    items.push(item)
    if (row.submission) {
      submissions.push(JSON.parse(String(row.submission)))
    }
  }
  items.reverse()
  submissions.reverse()
  return context
}

/** One query page of an export, in visible order and then the chat's sends. */
function readJournalDomainContinuationPage(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  clear: number,
  from: JournalContinuationFrom = { part: 'items', after: [] }
): JournalContinuationPage {
  const prefix = [target.sessionId, target.epoch] as const
  const continued: JournalContinuedPayload[] = []
  const page = { items: [], submissions: [], continued, next: null }
  const { after } = from
  if (from.part === 'items') {
    const rows = db
      .prepare(`SELECT ${EXPORT_PAYLOAD} AS payload_json, output_blob, sequence, sequence_index, ordinal
      FROM journal_items INDEXED BY journal_items_visible_position
      WHERE session_id=? AND epoch=? AND hidden=0 AND sequence>?
        ${after.length ? 'AND (sequence, sequence_index, ordinal)>(?, ?, ?)' : ''}
      ORDER BY sequence, sequence_index, ordinal LIMIT ?`)
      .all(...prefix, clear, ...after, PAGE)
    const items: AgentJournalRenderItem[] = []
    for (const row of rows) {
      const item = readJournalStoredRow(db, prefix, row)
      const taken = takeContinuedField(item)
      if (taken) {
        continued.push({
          index: items.length,
          itemId: item.itemId,
          revision: item.revision,
          ...taken
        })
      }
      items.push(item)
    }
    const next = nextPage(rows, ['sequence', 'sequence_index', 'ordinal'])
    return { ...page, items, next: { part: next.length ? 'items' : 'sends', after: next } }
  }
  // Unaccepted sends belong only to an uncleared context, matching the saved-prompt policy.
  const rows = db
    .prepare(`SELECT payload_json, submitted_at, ordinal, message_id
    FROM journal_submission_attempts INDEXED BY journal_submission_order
    WHERE session_id=? AND epoch=? AND current=1
      ${clear > 0 ? 'AND accepted_sequence>?' : ''}
      ${after.length ? 'AND (submitted_at, ordinal, message_id)>(?, ?, ?)' : ''}
    ORDER BY submitted_at, ordinal, message_id LIMIT ?`)
    .all(...prefix, ...(clear > 0 ? [clear] : []), ...after, PAGE)
  const next = nextPage(rows, ['submitted_at', 'ordinal', 'message_id'])
  return {
    ...page,
    submissions: rows.map((row) => JSON.parse(String(row.payload_json))),
    next: next.length ? { part: 'sends', after: next } : null
  }
}

function takeContinuedField(
  item: AgentJournalRenderItem
): Pick<JournalContinuedPayload, 'field' | 'bytes'> | null {
  const { body } = item
  const payload = body.kind === 'tool-call' ? body.output : body.kind === 'diff' ? body.patch : null
  if (!payload || !('continued' in payload)) {
    return null
  }
  const bytes = Number(payload.continued)
  delete payload.continued
  return { field: body.kind === 'diff' ? 'patch' : 'output', bytes }
}

/**
 * Writes one continued text's stored UTF-8 bytes to a new private file, extracting it once; the
 * reply carries only the size, so the text never crosses to main. Null once it is gone or revised.
 */
function spillJournalDomainContinuation(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  spill: JournalContinuationSpill
): { kind: 'continuation-spill'; bytes: number | null } {
  // A blob passes NUL, which text functions stop at.
  const row = db
    .prepare(`SELECT CAST(json_extract(payload_json,?) AS BLOB) AS bytes
      FROM journal_items WHERE session_id=? AND epoch=? AND item_id=? AND hidden=0 AND revision=?`)
    .get(`$.body.${spill.field}.head`, target.sessionId, target.epoch, spill.itemId, spill.revision)
  const bytes = row?.bytes
  if (!(bytes instanceof Uint8Array)) {
    return { kind: 'continuation-spill', bytes: null }
  }
  const fd = openSync(spill.path, 'wx', 0o600)
  try {
    for (let offset = 0; offset < bytes.length;) {
      offset += writeSync(fd, bytes, offset, Math.min(SPILL_WRITE_BYTES, bytes.length - offset))
    }
  } finally {
    closeSync(fd)
  }
  return { kind: 'continuation-spill', bytes: bytes.length }
}

/** The keyset after a full page; empty once a short page proves nothing follows. */
function nextPage(rows: readonly SqliteRow[], columns: readonly string[]): SqliteBindings {
  const last = rows.at(-1)
  return last && rows.length === PAGE ? columns.map((column) => last[column]) : []
}
