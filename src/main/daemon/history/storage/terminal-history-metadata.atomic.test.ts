import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import type * as NodeFsPromises from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  newTerminalHistoryMeta,
  updateTerminalHistoryProbedCwd,
  writeTerminalHistoryMeta
} from './terminal-history-metadata'

const failure: { armWrite: boolean; beforeRename?: () => void } = vi.hoisted(() => ({
  armWrite: false,
  beforeRename: undefined
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFsPromises>()
  const rename: typeof actual.rename = async (from, to) => {
    failure.beforeRename?.()
    return actual.rename(from, to)
  }
  const writeFile: typeof actual.writeFile = async (path, data, options) => {
    if (failure.armWrite) {
      await actual.writeFile(path, '{"cwd":"/tmp/work"', options)
      throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
    }
    return actual.writeFile(path, data, options)
  }
  return { ...actual, rename, writeFile }
})

describe('terminal history meta atomic write', () => {
  let dir: string
  const metaPath = (): string => join(dir, 'meta.json')

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mio-history-meta-atomic-'))
  })

  afterEach(() => {
    failure.armWrite = false
    failure.beforeRename = undefined
    rmSync(dir, { recursive: true, force: true })
  })

  it('preserves a session exit that races with publishing a probed cwd', async () => {
    const meta = newTerminalHistoryMeta({ cwd: '/tmp/work', cols: 80, rows: 24 }, null)
    await writeTerminalHistoryMeta(dir, meta)
    const ended = { ...meta, endedAt: '2026-12-01T00:00:00.000Z', exitCode: 1 }
    let exitWrite: Promise<void> | undefined
    failure.beforeRename = () => {
      failure.beforeRename = undefined
      exitWrite = writeTerminalHistoryMeta(dir, ended)
    }

    await updateTerminalHistoryProbedCwd(dir, '/tmp/next')
    await exitWrite

    expect(JSON.parse(readFileSync(metaPath(), 'utf-8'))).toEqual(ended)
    expect(readdirSync(dir)).toEqual(['meta.json'])
  })

  it('keeps the previous meta and no temp file when a write runs out of space', async () => {
    await writeTerminalHistoryMeta(dir, {
      ...newTerminalHistoryMeta({ cwd: '/tmp/work', cols: 120, rows: 40 }, null),
      endedAt: '2026-12-01T00:00:00.000Z',
      exitCode: 0
    })
    const before = readFileSync(metaPath(), 'utf-8')

    failure.armWrite = true
    await expect(
      writeTerminalHistoryMeta(
        dir,
        newTerminalHistoryMeta({ cwd: '/tmp/other', cols: 80, rows: 24 }, null)
      )
    ).rejects.toThrow('no space left on device')

    expect(readFileSync(metaPath(), 'utf-8')).toBe(before)
    expect(readdirSync(dir)).toEqual(['meta.json'])
  })
})
