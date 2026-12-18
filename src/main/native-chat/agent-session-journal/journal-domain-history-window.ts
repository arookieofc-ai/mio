import {
  AGENT_SESSION_HYDRATE_MAX_OWN_ROWS,
  AGENT_SESSION_HYDRATE_TARGET_TURNS
} from '../../../shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type Database from '../../sqlite/sync-database'
import type { SqliteRow } from '../../sqlite/sqlite-statement'
import { MAX_JOURNAL_LIFECYCLE_BATCH_MUTATIONS } from './durable-rows/journal-row-schema'
import { AGENT_SESSION_ITEM_WIRE_VERSION } from '../agent-session-wire/publication/history/agent-session-item-presentation-contract'
import type { HistoryItemForm } from '../agent-session-wire/publication/history/agent-session-history-page-bounds'
import { readJournalDomainClientForms } from './journal-domain-item-presentation'
import { readJournalDomainStopStates } from './journal-domain-item-display'

export type JournalDomainHistoryHeader = {
  itemId: string
  sequence: number
  sequenceIndex: number
  ordinal: number
  own: boolean
  turnMarker?: boolean
  subagentGroupKey: string | null
  /** Stored size without body reads; retained sources still need exact reader-form admission. */
  bytes: number | null
  submissionBytes?: number
}

export type JournalDomainHistoryTurnTarget = { minTurnMarkers: number; maxOwnRows: number }

export const HYDRATE_HISTORY_TURN_TARGET: JournalDomainHistoryTurnTarget = {
  minTurnMarkers: AGENT_SESSION_HYDRATE_TARGET_TURNS,
  maxOwnRows: AGENT_SESSION_HYDRATE_MAX_OWN_ROWS
}

/** Requires the item alias; octet_length reads a stored length, never the payload. */
export const JOURNAL_DOMAIN_HISTORY_SUBMISSION_BYTES = `COALESCE((SELECT octet_length(attempt.payload_json) FROM journal_submission_attempts attempt
    WHERE attempt.session_id=item.session_id AND attempt.epoch=item.epoch
      AND attempt.item_id=item.item_id AND attempt.current=1), 0)`
export const JOURNAL_DOMAIN_HISTORY_ITEM_BYTES = `CASE WHEN item.wire_version=${AGENT_SESSION_ITEM_WIRE_VERSION}
  THEN COALESCE(item.wire_bytes, octet_length(item.payload_json)) END
  + ${JOURNAL_DOMAIN_HISTORY_SUBMISSION_BYTES}`

/** Chooses the page's candidate identities before any body or submission is decoded. */
export function selectJournalDomainHistoryWindow(
  db: Database.Database,
  where: string,
  prefix: readonly [string, string],
  end: number,
  limit: number,
  sources: readonly JournalDomainHistoryHeader[] = [],
  turnTarget?: JournalDomainHistoryTurnTarget
): JournalDomainHistoryHeader[] {
  const maxOwnRows = turnTarget ? Math.max(limit, turnTarget.maxOwnRows) : limit
  const inRangeSources = sources.filter((source) => source.sequence < end)
  const headers = [
    ...selectJournalDomainHistoryHeaders(
      db,
      where,
      prefix,
      end,
      limit,
      maxOwnRows,
      inRangeSources.length === 0 ? turnTarget : undefined
    ),
    ...inRangeSources
  ].sort(
    (a, b) => b.sequence - a.sequence || b.sequenceIndex - a.sequenceIndex || b.ordinal - a.ordinal
  )
  const boundary = headers[2 * maxOwnRows - 1]?.sequence
  return historyWindow(
    boundary === undefined ? headers : headers.filter((header) => header.sequence >= boundary),
    limit,
    turnTarget
  )
}

function windowTargetReached(
  own: number,
  turnMarkers: number,
  limit: number,
  turnTarget?: JournalDomainHistoryTurnTarget
): boolean {
  return turnTarget
    ? (own >= limit && turnMarkers >= turnTarget.minTurnMarkers) || own >= turnTarget.maxOwnRows
    : own >= limit
}

/** Newest-first keyset over every scoped row: the existing 2×limit reach also caps sparse-root chats.
 *  An epoch+sequence cursor cannot split a sequence, so the boundary sequence is completed whole. */
function selectJournalDomainHistoryHeaders(
  db: Database.Database,
  where: string,
  prefix: readonly [string, string],
  end: number,
  limit: number,
  maxOwnRows: number,
  hydrateTarget?: JournalDomainHistoryTurnTarget
): JournalDomainHistoryHeader[] {
  const columns = `item_id, sequence, sequence_index, ordinal, root, subagent_row, subagent_group_key, turn_marker,
    CASE WHEN item.wire_version=${AGENT_SESSION_ITEM_WIRE_VERSION} THEN 0
      ELSE ${JOURNAL_DOMAIN_HISTORY_SUBMISSION_BYTES} END AS submission_bytes,
    ${JOURNAL_DOMAIN_HISTORY_ITEM_BYTES} AS bytes`
  const order = 'ORDER BY sequence DESC, sequence_index DESC, ordinal DESC'
  const cap = 2 * maxOwnRows
  const query = db.prepare(
    `SELECT ${columns} FROM journal_items item WHERE ${where} AND sequence<? ${order} LIMIT ?`
  )
  let rows: SqliteRow[]
  if (hydrateTarget) {
    rows = []
    let groupSeq: number | undefined
    let [groupOwn, groupTurns, own, turns] = [0, 0, 0, 0]
    let hasSubagentGroup = false
    // Like main's 2×limit candidates: a window holding a subagent group reads on to twice its rows.
    let stopAt: number | undefined
    for (const row of query.iterate(...prefix, end, cap)) {
      const sequence = Number(row.sequence)
      if (groupSeq !== undefined && sequence !== groupSeq) {
        own += groupOwn
        turns += groupTurns
        const reached = groupOwn > 0 && windowTargetReached(own, turns, limit, hydrateTarget)
        stopAt ??= reached ? (hasSubagentGroup ? 2 : 1) * rows.length : undefined
        groupOwn = 0
        groupTurns = 0
        if (stopAt !== undefined && rows.length >= stopAt) {
          break
        }
      }
      rows.push(row)
      groupSeq = sequence
      if (row.root === 1 && row.subagent_row === 0) {
        groupOwn += 1
        if (row.turn_marker === 1) {
          groupTurns += 1
        }
      }
      if (row.subagent_group_key !== null) {
        hasSubagentGroup = true
      }
    }
  } else {
    rows = query.all(...prefix, end, cap)
  }
  if (rows.length === cap) {
    const boundary = rows.at(-1)!.sequence
    const first = rows.findIndex((row) => row.sequence === boundary)
    // A source lifecycle row creates at most 200 positions; ordinary domain writes create one.
    const group = db
      .prepare(
        `SELECT ${columns} FROM journal_items item WHERE ${where} AND sequence=? ${order} LIMIT ?`
      )
      .all(...prefix, boundary, MAX_JOURNAL_LIFECYCLE_BATCH_MUTATIONS + 1)
    if (group.length > MAX_JOURNAL_LIFECYCLE_BATCH_MUTATIONS) {
      throw new Error('journal history exceeds the writer sequence group bound')
    }
    rows.splice(first, rows.length - first, ...group)
  }
  return rows.map((row: SqliteRow) => ({
    itemId: String(row.item_id),
    sequence: Number(row.sequence),
    sequenceIndex: Number(row.sequence_index),
    ordinal: Number(row.ordinal),
    own: row.root === 1 && row.subagent_row === 0,
    turnMarker: row.turn_marker === 1,
    subagentGroupKey: row.subagent_group_key === null ? null : String(row.subagent_group_key),
    bytes: row.bytes === null ? null : Number(row.bytes),
    submissionBytes: Number(row.submission_bytes)
  }))
}

function expandSubagentGroups(
  headers: readonly JournalDomainHistoryHeader[],
  start: number
): JournalDomainHistoryHeader[] {
  const firstOf = new Map<string, number>()
  for (const header of headers) {
    if (header.subagentGroupKey !== null) {
      firstOf.set(header.subagentGroupKey, header.sequence)
    }
  }
  let whole = start
  for (const header of headers) {
    if (header.sequence < whole) {
      break
    }
    if (header.subagentGroupKey !== null) {
      whole = Math.min(whole, firstOf.get(header.subagentGroupKey)!)
    }
  }
  return headers.filter((header) => header.sequence >= whole)
}

/** Window by own-agent rows, retaining interleaved subagent work and its whole groups within the candidates. */
function historyWindow(
  headers: readonly JournalDomainHistoryHeader[],
  limit: number,
  turnTarget?: JournalDomainHistoryTurnTarget
): JournalDomainHistoryHeader[] {
  let own = 0
  let turns = 0
  let start: number | undefined
  for (const group of journalDomainSequenceGroups(headers)) {
    const count = group.filter((header) => header.own).length
    if (count === 0) {
      continue
    }
    if (!turnTarget && own > 0 && own + count > limit) {
      return expandSubagentGroups(headers, start!)
    }
    own += count
    turns += group.filter((header) => header.own && header.turnMarker).length
    start = group[0]!.sequence
    if (turnTarget && windowTargetReached(own, turns, limit, turnTarget)) {
      return expandSubagentGroups(headers, start)
    }
  }
  return [...headers]
}

/** Newest whole groups whose stored sizes fit; a lone first group over budget is oversized. */
export function admitJournalDomainHistoryGroups(
  window: readonly JournalDomainHistoryHeader[],
  budgetBytes: number,
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  forms: Map<string, HistoryItemForm>
): { groups: JournalDomainHistoryHeader[][]; oversized: boolean } {
  const groups: JournalDomainHistoryHeader[][] = []
  let total = 0
  const states = readJournalDomainStopStates(
    db,
    target,
    window.filter((header) => header.bytes === null).map((header) => header.itemId)
  )
  for (const group of journalDomainSequenceGroups(window)) {
    const stale = group.filter((header) => header.bytes === null)
    const current = readJournalDomainClientForms(
      db,
      target,
      stale.map((header) => header.itemId),
      new Map(),
      states
    )
    const bytes = group.reduce(
      (sum, header) =>
        sum + (header.bytes ?? current.get(header.itemId)!.bytes + (header.submissionBytes ?? 0)),
      0
    )
    if (groups.length > 0 && total + bytes > budgetBytes) {
      break
    }
    for (const [id, form] of current) {
      forms.set(id, form)
    }
    groups.push(group)
    total += bytes
    if (bytes > budgetBytes) {
      return { groups, oversized: true }
    }
  }
  return { groups, oversized: false }
}

/** Newest group first; each group keeps render order. */
export function* journalDomainSequenceGroups<T extends { sequence: number }>(
  rows: readonly T[]
): Generator<T[]> {
  let group: T[] = []
  for (const row of rows) {
    if (group.length > 0 && row.sequence !== group[0]!.sequence) {
      yield group.toReversed()
      group = []
    }
    group.push(row)
  }
  if (group.length > 0) {
    yield group.toReversed()
  }
}

/** An oversized group's placeholders keep each row's identity and placement, never its body. */
export function readJournalDomainHistoryEnvelope(
  db: Database.Database,
  prefix: readonly [string, string],
  itemId: string
): AgentJournalRenderItem {
  const row = db
    .prepare(`SELECT placement_json AS envelope,revision,sequence,sequence_index FROM journal_items
      WHERE session_id=? AND epoch=? AND item_id=?`)
    .get(...prefix, itemId)!
  // The placeholder replaces the omitted body.
  return {
    ...JSON.parse(String(row.envelope)),
    revision: Number(row.revision),
    sequence: Number(row.sequence),
    sequenceIndex: Number(row.sequence_index)
  }
}
