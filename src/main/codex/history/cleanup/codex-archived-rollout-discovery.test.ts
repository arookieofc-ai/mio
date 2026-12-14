import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readCodexStateThreadInfo } from '../../../foreign-sqlite-readers/readers/codex-state-thread-info'
import SyncDatabase from '../../../sqlite/sync-database'
import {
  listBoundedArchivedCodexSessions,
  resetArchivedCodexDiscoveryCacheForTest
} from './codex-archived-rollout-discovery'
import { deleteCodexRolloutsPermanently } from './codex-rollout-permanent-delete'
import { createCodexRolloutStateReconciler } from './codex-rollout-state-reconciliation'

const OLD_DATE = new Date('2026-01-01T12:00:00.000Z')
const NOW_MS = new Date('2026-01-10T12:00:00.000Z').getTime()
const uuid = (index: number) => `${index.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`
const named = (id: string, extension = '.jsonl') => `rollout-2026-11-01T10-00-00-${id}${extension}`
const body = (cwd: string) =>
  `${JSON.stringify({
    type: 'session_meta',
    payload: { id: 'thread', cwd, cli_version: '0.166.0', history_mode: 'legacy' }
  })}\n${JSON.stringify({ type: 'response_item', payload: { type: 'message' } })}\n`

let root: string

beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), 'mio-codex-arch-'))
  vi.stubEnv('MIO_USER_DATA_PATH', join(root, 'user-data'))
  vi.stubEnv('CODEX_SQLITE_HOME', '')
  resetArchivedCodexDiscoveryCacheForTest()
})

afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
})

const write = (path: string, data: string | Buffer): string => {
  fs.mkdirSync(dirname(path), { recursive: true })
  fs.writeFileSync(path, data)
  fs.utimesSync(path, OLD_DATE, OLD_DATE)
  return path
}

describe('bounded archived Codex rollout discovery (#59916)', () => {
  it('rotates past the inspection cap and skips protected roots', async () => {
    const home = join(root, 'codex')
    const protectedRoot = join(root, 'protected')
    const symlinkHome = join(root, 'symlink-home')
    const gone = join(root, 'gone-workspace')
    const files = [1, 2, 3, 4, 5].map((index) =>
      write(
        join(home, 'archived_sessions', named(uuid(index), index === 5 ? '.jsonl.zst' : '.jsonl')),
        index === 5 ? zstdCompressSync(Buffer.from(body(gone))) : body(gone)
      )
    )
    write(join(protectedRoot, 'archived_sessions', named(uuid(99))), body(gone))
    if (process.platform !== 'win32') {
      fs.mkdirSync(symlinkHome, { recursive: true })
      fs.symlinkSync(
        join(protectedRoot, 'archived_sessions'),
        join(symlinkHome, 'archived_sessions')
      )
      fs.symlinkSync(files[0], join(home, 'archived_sessions', named(uuid(98))))
    }

    const found = new Set<string>()
    for (let pass = 0; pass < 3; pass += 1) {
      const batch = await listBoundedArchivedCodexSessions({
        homes: [home, symlinkHome],
        protectedRoots: [protectedRoot],
        scopePaths: [gone],
        existingFilePaths: [],
        now: NOW_MS,
        maxInspections: 2
      })
      expect(batch.length).toBeLessThanOrEqual(2)
      for (const item of batch) {
        found.add(item.filePath)
      }
    }
    expect([...found].sort()).toEqual([...files].sort())
  })

  it('rotates starting homes so later homes make progress after budget exhaustion', async () => {
    const firstHome = join(root, 'codex-first')
    const secondHome = join(root, 'codex-second')
    const gone = join(root, 'gone-workspace')
    const firstFile = write(join(firstHome, 'archived_sessions', named(uuid(1))), body(gone))
    const secondFile = write(join(secondHome, 'archived_sessions', named(uuid(2))), body(gone))
    resetArchivedCodexDiscoveryCacheForTest()

    const firstPass = await listBoundedArchivedCodexSessions({
      homes: [firstHome, secondHome],
      protectedRoots: [],
      scopePaths: [gone],
      existingFilePaths: [],
      now: NOW_MS,
      maxInspections: 1
    })
    const secondPass = await listBoundedArchivedCodexSessions({
      homes: [firstHome, secondHome],
      protectedRoots: [],
      scopePaths: [gone],
      existingFilePaths: [firstPass[0]?.filePath ?? ''],
      now: NOW_MS,
      maxInspections: 1
    })

    expect(firstPass.map((item) => item.filePath)).toEqual([firstFile])
    expect(secondPass.map((item) => item.filePath)).toEqual([secondFile])
  })

  it('ignores existing paths and their dated archived twins', async () => {
    const home = join(root, 'codex')
    const gone = join(root, 'gone-workspace')
    const existing = write(join(home, 'archived_sessions', named(uuid(1))), body(gone))

    const batch = await listBoundedArchivedCodexSessions({
      homes: [home],
      protectedRoots: [],
      scopePaths: [gone],
      existingFilePaths: [existing],
      now: NOW_MS,
      maxInspections: 1
    })

    expect(batch).toEqual([])
  })

  it('deletes an archived rollout after reconciling its state database entry', async () => {
    const home = join(root, 'codex')
    fs.mkdirSync(join(home, 'thread-writer-locks'), { recursive: true })
    const archived = write(join(home, 'archived_sessions', named(uuid(50))), body('/gone'))
    const database = new SyncDatabase(join(home, 'state_5.sqlite'))
    database.exec(
      `CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT, source TEXT); CREATE TABLE thread_spawn_edges (parent_thread_id TEXT, child_thread_id TEXT PRIMARY KEY); INSERT INTO threads VALUES ('${uuid(50)}', '${archived.replace(/'/g, "''")}', '');`
    )
    database.close()

    const cliCalls: string[] = []
    const reconciler = createCodexRolloutStateReconciler({
      readStateThreadInfo: async (databasePath, threadId) =>
        readCodexStateThreadInfo(databasePath, threadId),
      deleteSession: async (args) => {
        cliCalls.push(args.sessionId)
        fs.rmSync(archived, { force: true })
        return { outcome: 'deleted' }
      }
    })
    const result = await deleteCodexRolloutsPermanently(
      [{ agent: 'codex', filePath: archived }],
      async () => true,
      async () => ({ homes: [home], protectedRoots: [] }),
      undefined,
      async () => true,
      { reconciler }
    )

    expect(result).toEqual({ deleted: 1, failed: 0, freedBytes: body('/gone').length })
    expect(cliCalls).toEqual([uuid(50)])
    expect(fs.existsSync(archived)).toBe(false)
  })
})
