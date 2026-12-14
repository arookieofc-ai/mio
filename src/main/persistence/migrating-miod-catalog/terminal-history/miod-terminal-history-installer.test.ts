import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import type * as NodeFsPromises from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHistorySessionDirName } from '../../../daemon/history/storage/history-paths'
import { makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { getMiodMigrationReceivedBlobPath } from '../blob-transfer/miod-migration-blob-staging'
import {
  installMiodMigrationTerminalHistory,
  miodMigrationTerminalHistoryKey,
  movedPaneHistorySessionId
} from './miod-terminal-history-installer'

const fsFailures = vi.hoisted<{
  read: NodeJS.ErrnoException | null
  access: NodeJS.ErrnoException | null
}>(() => ({ read: null, access: null }))

vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual<typeof NodeFsPromises>('node:fs/promises')
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      if (fsFailures.read) {
        throw fsFailures.read
      }
      return actual.readFile(...args)
    },
    access: async (...args: Parameters<typeof actual.access>) => {
      if (fsFailures.access) {
        throw fsFailures.access
      }
      return actual.access(...args)
    }
  }
})

describe('installMiodMigrationTerminalHistory', () => {
  let root: string
  let historyRoot: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mio-moved-history-'))
    historyRoot = mkdtempSync(join(tmpdir(), 'mio-history-'))
  })

  afterEach(() => {
    fsFailures.read = null
    fsFailures.access = null
    rmSync(root, { recursive: true, force: true })
    rmSync(historyRoot, { recursive: true, force: true })
  })

  it('keeps the blob when the session cannot be read or proven absent', async () => {
    const migration = { migrationId: 'migration-1', manifestSha256: 'a'.repeat(64) }
    const paneKey = makePaneKey(`tab-${randomUUID()}`, randomUUID())
    const blob = getMiodMigrationReceivedBlobPath(root, migration, {
      blobKind: 'terminal-history',
      key: miodMigrationTerminalHistoryKey(paneKey)
    })
    mkdirSync(dirname(blob), { recursive: true })
    writeFileSync(
      blob,
      JSON.stringify({
        version: 1,
        paneKey,
        cwd: '/home/me/project',
        cols: 80,
        rows: 24,
        checkpoint: {
          snapshotAnsi: '',
          scrollbackAnsi: '',
          rehydrateSequences: '',
          cwd: null,
          cols: 80,
          rows: 24,
          modes: {
            bracketedPaste: false,
            mouseTracking: false,
            applicationCursor: false,
            alternateScreen: false
          },
          scrollbackLines: 0,
          checkpointedAt: '2026-11-30T00:00:00.000Z'
        }
      })
    )
    const install = () =>
      installMiodMigrationTerminalHistory({
        migration,
        root,
        historyRoot,
        paneWorktreeId: () => 'repo::/workspace',
        workspacePath: () => '/workspace',
        now: 0
      })

    fsFailures.read = Object.assign(new Error('EACCES'), { code: 'EACCES' })
    await expect(install()).rejects.toThrow('EACCES')
    expect(existsSync(blob)).toBe(true)
    expect(readdirSync(historyRoot)).toEqual([])

    fsFailures.read = null
    fsFailures.access = Object.assign(new Error('EIO'), { code: 'EIO' })
    await expect(install()).rejects.toThrow('EIO')
    expect(existsSync(blob)).toBe(true)
    expect(readdirSync(historyRoot)).toEqual([])

    fsFailures.access = Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    await install()
    expect(existsSync(blob)).toBe(false)
    const sessionId = movedPaneHistorySessionId('repo::/workspace', paneKey)
    expect(readdirSync(join(historyRoot, getHistorySessionDirName(sessionId))).sort()).toEqual([
      'checkpoint.json',
      'meta.json'
    ])
  })
})
