import { existsSync } from 'node:fs'
import { isRecord } from '../../../shared/validation/is-record'
import SyncDatabase from '../../sqlite/sync-database'
import type {
  CodexStateThreadDescendant,
  CodexStateThreadInfo
} from '../foreign-sqlite-reader-protocol'

const SOURCE_PARENT_EXPR =
  "CASE WHEN json_valid(source) THEN lower(json_extract(source,'$.subagent.thread_spawn.parent_thread_id')) END"

function readString(row: unknown, key: 'id' | 'name' | 'rollout_path'): string | null {
  const value = isRecord(row) ? row[key] : null
  return typeof value === 'string' ? value : null
}

/** Worker only: reads one Codex thread and its spawned descendants without touching Electron main. */
export function readCodexStateThreadInfo(dbPath: string, threadId: string): CodexStateThreadInfo {
  if (!existsSync(dbPath)) {
    return { ok: true, rolloutPath: null, children: [] }
  }
  let database: SyncDatabase | null = null
  try {
    database = new SyncDatabase(dbPath, {
      readonly: true,
      fileMustExist: true,
      timeout: 250
    })
    const hasTable = (name: string) =>
      Boolean(
        database!.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
      )
    const hasThreads = hasTable('threads')
    const columns = new Set(
      hasThreads
        ? database
            .prepare('PRAGMA table_info(threads)')
            .all()
            .map((row) => readString(row, 'name'))
        : []
    )
    const normalizedThreadId = threadId.toLowerCase()
    const hasRolloutPath = columns.has('rollout_path')
    const exactRow = hasRolloutPath
      ? database
          .prepare('SELECT rollout_path FROM threads WHERE id=? LIMIT 1')
          .get(normalizedThreadId)
      : undefined
    const rolloutPath = readString(exactRow, 'rollout_path')

    const edgeTerms: string[] = []
    if (hasTable('thread_spawn_edges')) {
      edgeTerms.push(
        'SELECT parent_thread_id AS parent, child_thread_id AS child FROM thread_spawn_edges'
      )
    }
    if (columns.has('source')) {
      edgeTerms.push(
        `SELECT ${SOURCE_PARENT_EXPR} AS parent, id AS child FROM threads WHERE ${SOURCE_PARENT_EXPR} IS NOT NULL`
      )
    }
    const selectSql = hasRolloutPath
      ? 'SELECT DISTINCT descendants.id AS id, threads.rollout_path AS rollout_path FROM descendants LEFT JOIN threads ON threads.id=descendants.id'
      : 'SELECT DISTINCT descendants.id AS id, NULL AS rollout_path FROM descendants'
    const rows =
      edgeTerms.length > 0
        ? database
            .prepare(
              `WITH RECURSIVE edges(parent, child) AS (${edgeTerms.join(' UNION ')}), descendants(id) AS (SELECT child FROM edges WHERE parent=? UNION SELECT edges.child FROM edges JOIN descendants ON edges.parent=descendants.id) ${selectSql}`
            )
            .all(normalizedThreadId)
        : []

    const descendants = new Map<string, CodexStateThreadDescendant>()
    for (const row of rows) {
      const id = readString(row, 'id')?.toLowerCase() ?? ''
      if (!id || id === normalizedThreadId) {
        continue
      }
      const rolloutPath = readString(row, 'rollout_path')
      const previous = descendants.get(id)
      if (!previous || (!previous.rolloutPath && rolloutPath)) {
        descendants.set(id, { id, rolloutPath })
      }
    }
    return { ok: true, rolloutPath, children: [...descendants.values()] }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  } finally {
    database?.close()
  }
}
