/**
 * The driver end to end with its real journal, quiesce, transfer, reset and finish, against a fake
 * host catalog and fake terminal ports. The state machine itself is the contract: phases land in
 * order, a commit is asked for only with `blobs-transferred` durable, and an interrupted run goes
 * back to zero or forward to the commit — never a guess.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  MiodMigrationCatalogState,
  MiodMigrationManifest
} from '../../../shared/miod-migration/miod-migration-manifest'
import { MIOD_MIGRATION_MANIFEST_VERSION } from '../../../shared/miod-migration/miod-migration-manifest-validation'
import type { WslMoveCutover } from '../../../shared/wsl-move/wsl-move-cutover'
import { wslMoveJournalKey } from '../../../shared/wsl-move/wsl-move-cutover'
import { wslMoveCutoverFixture } from '../__fixtures__/wsl-mover/wsl-move-cutover-fixture'
import type * as CutoverJournal from './cutover-recovery/wsl-move-cutover-journal'
import { listWslMoveCutovers } from './cutover-recovery/wsl-move-cutover-journal'
import { resetWslMoveDesktopRewriteStoresForTests } from './desktop-state/wsl-move-desktop-rewrite-stores'
import type { WslMoveDriverDeps, WslMoveHost } from './execution/wsl-move-driver-ports'
import type { WslMovePrepared } from './execution/wsl-move-driver-plan'
import { cancelWslMove } from './orchestration/wsl-move-running-moves'

const { manifest } = wslMoveCutoverFixture('move-1')

// The pause and the planning boundary are faked; everything durable runs for real.
const prepared = vi.hoisted(() => vi.fn())
const pauseWslMoveScope = vi.hoisted(() => vi.fn())
const writeWslMoveCutover = vi.hoisted(() => vi.fn())
vi.mock('./execution/wsl-move-driver-plan', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  prepareWslMove: prepared
}))
vi.mock('./execution/wsl-move-driver-pause', () => ({ pauseWslMoveScope }))
vi.mock('./cutover-recovery/wsl-move-cutover-journal', async (importOriginal) => {
  const original = await importOriginal<typeof CutoverJournal>()
  writeWslMoveCutover.mockImplementation((path: string, cutover: WslMoveCutover) =>
    original.writeWslMoveCutover(path, cutover)
  )
  return { ...original, writeWslMoveCutover }
})
vi.mock('../../wsl/discovery/wsl-background-distro-gate', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isWslDistroRunningForBackgroundWork: async () => true
}))

const { runWslMove } = await import('./execution/wsl-move-driver')
const { commitWslMove } = await import('./execution/wsl-move-driver-transfer')

let userDataPath: string
beforeEach(() => {
  userDataPath = mkdtempSync(join(tmpdir(), 'wsl-move-driver-'))
})
afterEach(() => {
  resetWslMoveDesktopRewriteStoresForTests()
  rmSync(userDataPath, { recursive: true, force: true })
})

const phases = (): string[] => writeWslMoveCutover.mock.calls.map((call) => call[1].phase)

function fakeHost(
  hooks: {
    onStage?: () => void
    commitWithBlobs?: (commit: () => void) => Promise<MiodMigrationCatalogState>
  } = {}
): { host: WslMoveHost; calls: string[] } {
  let state: 'absent' | 'staged' | 'committed' = 'absent'
  const calls: string[] = []
  const catalogState = (): MiodMigrationCatalogState =>
    state === 'absent'
      ? { state, migrationId: 'move-1', manifestSha256: manifest.manifestSha256 }
      : state === 'staged'
        ? {
            state,
            migrationId: 'move-1',
            manifestSha256: manifest.manifestSha256,
            stagedAt: '2026-10-13T00:00:00.000Z'
          }
        : {
            state,
            migrationId: 'move-1',
            manifestSha256: manifest.manifestSha256,
            receipt: {
              version: MIOD_MIGRATION_MANIFEST_VERSION,
              migrationId: 'move-1',
              manifestSha256: manifest.manifestSha256,
              source: manifest.source,
              importedAt: '2026-10-13T00:00:00.000Z',
              repositoryIds: ['repo-1'],
              projectGroupIds: [],
              folderWorkspaceIds: []
            }
          }
  const host: WslMoveHost = {
    environmentId: 'wsl:Ubuntu',
    name: 'Ubuntu',
    capabilities: [],
    catalog: {
      readState: async () => catalogState(),
      stage: async () => {
        calls.push('stage')
        hooks.onStage?.()
        state = 'staged'
        return catalogState()
      },
      commit: async () => {
        calls.push('commit')
        state = 'committed'
        return catalogState()
      },
      abort: async () => {
        calls.push('abort')
        state = 'absent'
        return {
          state: 'absent',
          migrationId: 'move-1',
          manifestSha256: manifest.manifestSha256,
          aborted: true
        }
      },
      abortByReference: async () => ({
        state: 'absent',
        migrationId: 'move-1',
        manifestSha256: manifest.manifestSha256,
        aborted: true
      }),
      stageChunk: async () => {
        throw new Error('no snapshots in this fixture')
      },
      readCapabilities: async () => [],
      stageBlobChunk: async () => {
        throw new Error('no blobs in this fixture')
      }
    },
    commitWithBlobs: async (sent: MiodMigrationManifest) => {
      calls.push('commitWithBlobs')
      expect(sent.migrationId).toBe('move-1')
      // The durable-proof rule read back from disk: the commit may only be asked for once
      // `blobs-transferred` is journaled.
      expect(
        listWslMoveCutovers(userDataPath).find((entry) => entry.migrationId === 'move-1')?.phase
      ).toBe('blobs-transferred')
      if (hooks.commitWithBlobs) {
        return hooks.commitWithBlobs(() => {
          state = 'committed'
        })
      }
      state = 'committed'
      return catalogState()
    },
    blobs: {
      stageChunk: async () => {
        throw new Error('no blobs in this fixture')
      }
    },
    readHolding: async () => ({ repoIds: [], folderWorkspaceIds: [], highestGeneration: 0 })
  }
  return { host, calls }
}

function depsFor(host: WslMoveHost, extras: Partial<WslMoveDriverDeps> = {}): WslMoveDriverDeps {
  const emptyExport = () => ({
    manifest,
    blockers: [],
    inFlightAutomationRunIds: [],
    workspaceIds: ['repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo-1'],
    workspaceKeys: ['repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo-1'],
    worktrees: [],
    automationsToReenable: []
  })
  return {
    userDataPath,
    readCatalog: () => ({ repos: [], folderWorkspaces: [], projectGroups: [] }),
    connectHost: async () => host,
    isDistroRegistered: async () => true,
    exportManifest: emptyExport,
    gateInputs: async () => ({ panes: [], runningAutomationRunIds: [], activeDispatchIds: [] }),
    listPanes: () => [],
    quiesce: {
      sleepWorkspaces: async () => ({ failedWorktreeIds: [] }),
      livePtyIds: () => [],
      captureRestoreHints: async () => ({
        hints: [],
        unreadablePaneKeys: [],
        noCwdPaneKeys: [],
        staleCwdPaneKeys: []
      }),
      proveExited: async () => ({ verdict: 'exited' }),
      wait: async () => {}
    },
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the run never reads snapshot chunks without snapshots.
    snapshots: {} as WslMoveDriverDeps['snapshots'],
    shellHistory: async () => ({
      descriptors: [],
      source: { readChunk: async () => Buffer.alloc(0) }
    }),
    finishOnDesktop: async () => {},
    progress: () => {},
    newMigrationId: () => 'move-1',
    now: () => new Date('2026-10-13T00:00:00.000Z'),
    ...extras
  }
}

function fakePrepared(host: WslMoveHost): WslMovePrepared {
  return {
    host,
    plan: {
      distro: 'Ubuntu',
      journalKey: wslMoveJournalKey('Ubuntu'),
      generation: 1,
      repoIds: ['repo-1'],
      folderWorkspaceIds: [],
      changed: [],
      removed: [],
      heldByHost: [],
      refused: []
    },
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the run re-exports; the prepared export is only carried.
    exported: {} as WslMovePrepared['exported'],
    scope: {
      workspaceIds: ['repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo-1'],
      workspaceKeys: new Set(['repo-1::\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo-1'])
    },
    blockers: []
  }
}

beforeEach(() => {
  writeWslMoveCutover.mockClear()
})

describe('runWslMove', () => {
  it('journals each phase in order and asks for the commit only once it is durable', async () => {
    const { host, calls } = fakeHost()
    prepared.mockResolvedValue(fakePrepared(host))
    pauseWslMoveScope.mockResolvedValue({ panes: [] })
    const result = await runWslMove(depsFor(host), { distro: 'Ubuntu' })
    expect(result).toMatchObject({
      outcome: 'moved',
      migrationId: 'move-1',
      phase: 'destination-committed',
      reloadRequired: true
    })
    expect(phases()).toEqual([
      'prepared',
      'source-fenced',
      'quiesced',
      'destination-staged',
      'blobs-transferred',
      'destination-committed'
    ])
    expect(calls).toEqual(['stage', 'stage', 'commitWithBlobs'])
    expect(
      listWslMoveCutovers(userDataPath).find((entry) => entry.migrationId === 'move-1')?.phase
    ).toBe('destination-committed')
  })

  it('puts the move back and never commits when it is cancelled mid-copy', async () => {
    const { host, calls } = fakeHost()
    prepared.mockResolvedValue(fakePrepared(host))
    pauseWslMoveScope.mockResolvedValue({ panes: [] })
    const deps = depsFor(host, {
      shellHistory: async () => {
        expect(cancelWslMove('Ubuntu')).toBe(true)
        return { descriptors: [], source: { readChunk: async () => Buffer.alloc(0) } }
      }
    })
    const result = await runWslMove(deps, { distro: 'Ubuntu' })
    expect(result).toEqual({ outcome: 'refused', code: 'wsl_move_cancelled' })
    expect(calls).toContain('abort')
    expect(calls).not.toContain('commitWithBlobs')
    expect(listWslMoveCutovers(userDataPath)).toEqual([])
  })

  it('carries a commit that landed forward when its reply was lost', async () => {
    const { host, calls } = fakeHost({
      commitWithBlobs: async (commit) => {
        // The commit landed; only the acknowledgement was lost.
        commit()
        throw new Error('reply lost')
      }
    })
    prepared.mockResolvedValue(fakePrepared(host))
    pauseWslMoveScope.mockResolvedValue({ panes: [] })
    const result = await runWslMove(depsFor(host), { distro: 'Ubuntu' })
    // The reset proved the commit by the host's durable answer and finished forward.
    expect(calls).toContain('commit')
    expect(result).toMatchObject({ outcome: 'moved', migrationId: 'move-1' })
    expect(
      listWslMoveCutovers(userDataPath).find((entry) => entry.migrationId === 'move-1')?.phase
    ).toBe('destination-committed')
  })

  it('waits for the host when the reply and the host are both gone past the point of no return', async () => {
    const { host } = fakeHost({
      commitWithBlobs: async () => {
        throw new Error('reply lost')
      }
    })
    prepared.mockResolvedValue(fakePrepared(host))
    pauseWslMoveScope.mockResolvedValue({ panes: [] })
    host.catalog.readState = async () => {
      throw new Error('host unreachable')
    }
    host.catalog.abortByReference = async () => {
      throw new Error('host unreachable')
    }
    const result = await runWslMove(depsFor(host), { distro: 'Ubuntu' })
    expect(result).toMatchObject({ outcome: 'waiting-for-host', migrationId: 'move-1' })
    // The fence stays: the record that may hide a commit is not lifted.
    expect(
      listWslMoveCutovers(userDataPath).find((entry) => entry.migrationId === 'move-1')?.phase
    ).toBe('blobs-transferred')
  })

  it('refuses a second run of the distro while one is in flight', async () => {
    const { host } = fakeHost()
    let releasePause: () => void = () => {}
    prepared.mockResolvedValue(fakePrepared(host))
    pauseWslMoveScope.mockImplementation(
      () =>
        new Promise((resolve) => {
          releasePause = () => resolve({ panes: [] })
        })
    )
    const first = runWslMove(depsFor(host), { distro: 'Ubuntu' })
    const second = await runWslMove(depsFor(host), { distro: 'Ubuntu' })
    expect(second).toMatchObject({ outcome: 'refused', code: 'wsl_move_already_running' })
    releasePause()
    expect(await first).toMatchObject({ outcome: 'moved' })
  })
})

describe('the commit request’s durable proof', () => {
  it('refuses a commit asked for before `blobs-transferred` is journaled', async () => {
    const { host, calls } = fakeHost()
    const quiesced = wslMoveCutoverFixture('move-1', 'quiesced')
    await expect(commitWslMove(depsFor(host), host, quiesced, [])).rejects.toThrow(
      'wsl_move_commit_before_blobs_transferred'
    )
    expect(calls).toEqual([])
  })
})
