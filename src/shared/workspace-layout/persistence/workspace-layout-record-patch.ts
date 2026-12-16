// Isolate command edits by diffing saves before/after the command; patch only those fields onto stored data so unrelated Loader normalizations remain unwritten.

import { MIO_LAYOUT_OWNER_IS_MAIN } from '../layout-owner-switch'
import type { WorkspaceSessionState } from '../../workspace-session/workspace-session-state-types'
import { editorFileKey } from '../editor-tabs/workspace-layout-editor-tab-file'
import { adoptTouchedFoldedRows } from './workspace-layout-folded-rows'

type Json = Record<string, unknown>

/** Per-workspace lists of records, matched by id rather than replaced whole. */
const LIST_FIELDS: Record<string, (record: Json) => unknown> = {
  tabsByWorktree: (record) => record.id,
  unifiedTabs: (record) => record.id,
  tabGroups: (record) => record.id,
  // Why the switch: a local and a runtime-environment file can share a path in a layout-owner build.
  openFilesByWorktree: (record) =>
    MIO_LAYOUT_OWNER_IS_MAIN && typeof record.filePath === 'string'
      ? editorFileKey({
          filePath: record.filePath,
          runtimeEnvironmentId:
            typeof record.runtimeEnvironmentId === 'string' ? record.runtimeEnvironmentId : null
        })
      : record.filePath,
  browserTabsByWorktree: (record) => record.id
}

// Patch session maps to record depth; changed record fields are replaced whole, matching diffStoredSession.
const MAP_RECORD_DEPTH = 2

/** Field → the keys of its map the patch wrote; null when it wrote the field whole. */
export type TouchedSessionRecords = Map<string, Set<string> | null>

/** Write touched records as after has them, including whole records supplied by load and touched folded legacy rows in loaded form. Preserve untouched stored records and return stored for a no-op. `touched` collects what it wrote. */
export function patchStoredSession(
  stored: WorkspaceSessionState,
  before: WorkspaceSessionState,
  after: WorkspaceSessionState,
  touched?: TouchedSessionRecords,
  /** The only workspaces the edit can touch; absent means any. */
  workspaces?: readonly string[]
): WorkspaceSessionState {
  const patched = patchRecords(stored, before, after, touched)
  const adopted = adoptTouchedFoldedRows(stored, patched, before, workspaces)
  return adopted === stored ? patched : patchRecords(adopted, before, after, touched)
}

function patchRecords(
  stored: WorkspaceSessionState,
  before: WorkspaceSessionState,
  after: WorkspaceSessionState,
  touched: TouchedSessionRecords | undefined
): WorkspaceSessionState {
  const beforeFields = toJson(before)
  const afterFields = toJson(after)
  const changed = changedKeys(beforeFields, afterFields)
  if (changed.length === 0) {
    return stored
  }
  const storedFields = toJson(stored)
  const patched: Json = { ...storedFields }
  for (const field of changed) {
    const idOf = LIST_FIELDS[field]
    const beforeField = beforeFields[field]
    const afterField = afterFields[field]
    // The command dropped the field: stored records the load never read go with it.
    if (afterField === undefined) {
      touched?.set(field, null)
      delete patched[field]
    } else if (idOf) {
      const keys = changedKeys(asJson(beforeField), asJson(afterField))
      touched?.set(field, new Set(keys))
      patched[field] = patchLists(
        asJson(storedFields[field]),
        asJson(beforeField),
        asJson(afterField),
        idOf,
        keys
      )
    } else {
      const keys =
        isRecord(beforeField) && isRecord(afterField) ? changedKeys(beforeField, afterField) : null
      touched?.set(field, keys && new Set(keys))
      patched[field] = patchValue(
        storedFields[field],
        beforeField,
        afterField,
        MAP_RECORD_DEPTH,
        keys ?? undefined
      )
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every field is the stored session's own or copied from `after`, a WorkspaceSessionState.
  return patched as unknown as WorkspaceSessionState
}

function patchLists(
  stored: Json,
  before: Json,
  after: Json,
  idOf: (record: Json) => unknown,
  keys: readonly string[]
): Json {
  const patched: Json = { ...stored }
  for (const key of keys) {
    const list = patchList(asList(stored[key]), asList(before[key]), asList(after[key]), idOf)
    if (list.length === 0 && (after[key] === undefined || stored[key] === undefined)) {
      delete patched[key]
    } else {
      patched[key] = list
    }
  }
  return patched
}

function indexRecordsById(list: Json[], idOf: (record: Json) => unknown): Map<unknown, Json> {
  const records = new Map<unknown, Json>()
  for (const record of list) {
    const id = idOf(record)
    if (!records.has(id)) {
      records.set(id, record)
    }
  }
  return records
}

function firstRecordPositions(list: Json[], idOf: (record: Json) => unknown): Map<unknown, number> {
  const positions = new Map<unknown, number>()
  for (const [index, record] of list.entries()) {
    const id = idOf(record)
    if (!positions.has(id) && !Number.isNaN(id)) {
      positions.set(id, index)
    }
  }
  return positions
}

function patchList(stored: Json[], before: Json[], after: Json[], idOf: (record: Json) => unknown) {
  const beforeById = indexRecordsById(before, idOf)
  const afterById = indexRecordsById(after, idOf)
  const positions = firstRecordPositions(stored, idOf)
  const beforeIds = before.map(idOf)
  const afterIds = after.map(idOf)
  const ids = new Set([...beforeIds, ...afterIds])
  const updates = [...stored]
  const removed = new Set<number>()
  const inserted: Json[] = []
  // Unchanged relative order means renumbering only closed a removed record’s gap.
  const renumberedOnly = sameJson(
    beforeIds.filter((id) => afterById.has(id)),
    afterIds.filter((id) => beforeById.has(id))
  )
  for (const id of ids) {
    const old = beforeById.get(id)
    const next = afterById.get(id)
    if (sameJson(old, next)) {
      continue
    }
    const index = positions.get(id) ?? -1
    // Do not materialize load-supplied siblings that the command merely renumbered.
    if (
      index === -1 &&
      renumberedOnly &&
      old &&
      next &&
      sameJson({ ...old, sortOrder: 0 }, { ...next, sortOrder: 0 })
    ) {
      continue
    }
    if (!next) {
      if (index !== -1) {
        removed.add(index)
      }
    } else if (index !== -1) {
      updates[index] = asJson(patchValue(updates[index], old, next, 1))
    } else {
      inserted.push(next)
    }
  }
  const result = removed.size ? updates.filter((_, index) => !removed.has(index)) : updates
  for (const next of inserted) {
    result.splice(insertionIndex(result, after, after.indexOf(next), idOf), 0, next)
  }
  if (sameJson(beforeIds, afterIds)) {
    return result
  }
  // The command reordered its own records: they take `after`'s order in the slots they hold.
  const resultById = indexRecordsById(result, idOf)
  const queue = afterIds
    .map((id) => resultById.get(id))
    .filter((record): record is Json => record !== undefined)
  let nextIndex = 0
  return result.map((record) =>
    afterById.has(idOf(record)) ? (queue[nextIndex++] ?? record) : record
  )
}

function insertionIndex(
  result: Json[],
  after: Json[],
  position: number,
  idOf: (record: Json) => unknown
): number {
  for (let at = position - 1; at >= 0; at--) {
    const precedingId = idOf(after[at])
    const index = result.findIndex((record) => idOf(record) === precedingId)
    if (index !== -1) {
      return index + 1
    }
  }
  return position === 0 ? 0 : result.length
}

/** `keys`: before's and after's differing keys, when the caller already has them. */
function patchValue(
  stored: unknown,
  before: unknown,
  after: unknown,
  depth: number,
  keys?: readonly string[]
): unknown {
  // A record the stored partition lacks is written whole; a missing map is patched key by key.
  if (
    depth === 0 ||
    !isRecord(before) ||
    !isRecord(after) ||
    (!isRecord(stored) && depth !== MAP_RECORD_DEPTH)
  ) {
    return after
  }
  const base = asJson(stored)
  const patched: Json = { ...base }
  for (const key of keys ?? changedKeys(before, after)) {
    if (after[key] === undefined) {
      delete patched[key]
    } else {
      patched[key] = patchValue(base[key], before[key], after[key], depth - 1)
    }
  }
  return patched
}

function changedKeys(before: Json, after: Json): string[] {
  const changed: string[] = []
  for (const key of Object.keys(before)) {
    if (!sameJson(before[key], after[key])) {
      changed.push(key)
    }
  }
  for (const key of Object.keys(after)) {
    if (!Object.hasOwn(before, key) && !sameJson(before[key], after[key])) {
      changed.push(key)
    }
  }
  return changed
}

/** Deep equality where key order and undefined-valued keys do not count, as stableJson. */
function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameJson(value, right[index]))
    )
  }
  if (!isRecord(left) || !isRecord(right)) {
    return false
  }
  for (const key of Object.keys(left)) {
    if (!sameJson(left[key], right[key])) {
      return false
    }
  }
  for (const key of Object.keys(right)) {
    if (!Object.hasOwn(left, key) && !sameJson(left[key], right[key])) {
      return false
    }
  }
  return true
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asJson(value: unknown): Json {
  return isRecord(value) ? value : {}
}

function asList(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

function toJson(session: WorkspaceSessionState): Json {
  return { ...session }
}
