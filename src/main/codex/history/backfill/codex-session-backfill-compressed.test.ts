import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as CodexHomePathsModule from '../../configuration/homes/codex-home-paths'
import { listCodexSessionRolloutFilesIncrementally } from '../rollouts/codex-session-file-listing'
import {
  backfillManagedCodexSessionsIntoSystemHome,
  resolveCodexSessionBackfillPaths,
  startCodexSessionBackfillInBackground
} from './codex-session-backfill'
import { readCodexSessionBackfillBaseline } from './codex-session-backfill-marker'

const homePathsState = vi.hoisted(() => ({ root: '' }))
vi.mock('../../configuration/homes/codex-home-paths', async (importOriginal) => {
  const actual = await importOriginal<typeof CodexHomePathsModule>()
  return {
    ...actual,
    resolveMioManagedCodexHomePath: () => join(homePathsState.root, 'managed'),
    getSystemCodexHomePath: () => join(homePathsState.root, 'system'),
    getCodexSessionBackfillStateDirPath: () => join(homePathsState.root, 'state')
  }
})

describe('compressed rollout backfill', () => {
  let root: string
  let paths: ReturnType<typeof resolveCodexSessionBackfillPaths>
  const rollout = (stamp: string) =>
    join('2026', '01', '01', `rollout-${stamp}-11111111-0000-4000-8000-000000000000.jsonl`)
  const seed = (name: string, content = '{}\n') => {
    const path = join(paths.managedSessionsRoot, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
    return path
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mio-codex-backfill-'))
    homePathsState.root = root
    paths = resolveCodexSessionBackfillPaths()
  })

  afterEach(() => {
    homePathsState.root = ''
    rmSync(root, { recursive: true, force: true })
  })

  it('backfills compressed-only rollouts and prefers a plain twin', async () => {
    const compressed = `${rollout('a')}.zst`
    const plain = rollout('b')
    const compressedTwin = `${plain}.zst`
    seed(compressed)
    seed(plain)
    seed(compressedTwin)

    const summary = await backfillManagedCodexSessionsIntoSystemHome(paths)

    expect(summary).toMatchObject({ linkedFiles: 2, failedFiles: 0 })
    expect(existsSync(join(paths.systemSessionsRoot, compressed))).toBe(true)
    expect(existsSync(join(paths.systemSessionsRoot, plain))).toBe(true)
    expect(existsSync(join(paths.systemSessionsRoot, compressedTwin))).toBe(false)
  })

  it('owes one full walk for a legacy marker and records v5 after it settles', async () => {
    const compressed = `${rollout('a')}.zst`
    seed(compressed)
    mkdirSync(dirname(paths.markerPath), { recursive: true })
    writeFileSync(
      paths.markerPath,
      JSON.stringify({
        version: 4,
        coverage: 'full',
        systemSessionsRoot: paths.systemSessionsRoot,
        baselineScannedFiles: 1
      })
    )

    expect(
      await readCodexSessionBackfillBaseline(paths.markerPath, paths.systemSessionsRoot)
    ).toMatchObject({ compressedRolloutWalkOwed: true, needsScan: true })
    const summary = await startCodexSessionBackfillInBackground()
    expect(summary?.linkedFiles).toBe(1)
    expect(JSON.parse(readFileSync(paths.markerPath, 'utf8'))).toMatchObject({
      version: 5,
      compressedRolloutWalkOwed: false
    })
  })

  it('includes symlink rollouts only when requested', async () => {
    const target = join(root, 'target.jsonl')
    writeFileSync(target, '{}\n')
    const link = join(root, 'rollout-link.jsonl')
    try {
      symlinkSync(target, link)
    } catch (error) {
      if (
        process.platform === 'win32' &&
        error instanceof Error &&
        'code' in error &&
        (error.code === 'EPERM' || error.code === 'EACCES')
      ) {
        return
      }
      throw error
    }
    const withoutSymlinks: string[] = []
    for await (const path of listCodexSessionRolloutFilesIncrementally(root, {})) {
      withoutSymlinks.push(path)
    }
    const withSymlinks: string[] = []
    for await (const path of listCodexSessionRolloutFilesIncrementally(root, {
      includeSymlinks: true
    })) {
      withSymlinks.push(path)
    }
    expect(withoutSymlinks).not.toContain(link)
    expect(withSymlinks).toContain(link)
  })
})
