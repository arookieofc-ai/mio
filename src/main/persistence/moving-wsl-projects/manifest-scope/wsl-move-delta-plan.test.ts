import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { wslMoveCutoverFixture as cutover } from '../../__fixtures__/wsl-mover/wsl-move-cutover-fixture'
import { seedWslMoveCutover } from '../../__fixtures__/wsl-mover/wsl-move-journal-seeding'
import type { MiodMigrationManifest } from '../../../../shared/miod-migration/miod-migration-manifest'
import { wslMoveJournalKey } from '../../../../shared/wsl-move/wsl-move-cutover'
import { computeMiodMigrationManifestSha256 } from '../../../miod/migration/miod-migration-manifest-digest'
import {
  listWslMoveCutoverChain,
  listWslMoveCutovers
} from '../cutover-recovery/wsl-move-cutover-journal'
import { resetWslMoveDesktopRewriteStoresForTests } from '../desktop-state/wsl-move-desktop-rewrite-stores'
import { journalWslMove, planWslMove, type WslMovePlan } from './wsl-move-delta-plan'

let userDataPath: string

it('keeps conflicting and duplicate WSL folders out of a partial move', () => {
  const share = String.raw`\\wsl.localhost\Ubuntu`
  const repo = (id: string, path: string) => ({
    id,
    path,
    displayName: id,
    badgeColor: '#000',
    addedAt: 0
  })
  const result = planWslMove(
    userDataPath,
    {
      repos: [
        repo('taken', `${share}\\home\\old`),
        repo('fresh', `${share}\\home\\new`),
        repo('duplicate', 'W:\\home\\new')
      ],
      projectGroups: [],
      folderWorkspaces: []
    },
    'Ubuntu',
    {
      repos: [{ id: 'different', path: '/home/old' }],
      repoIds: ['different'],
      folderWorkspaceIds: [],
      highestGeneration: 0
    },
    undefined,
    { mappedDrives: [{ letter: 'W', share }] }
  )
  expect(result).toMatchObject({
    outcome: 'ready',
    plan: {
      repoIds: ['fresh'],
      refused: [
        { kind: 'repo', id: 'taken', reason: 'host-path-conflict' },
        { kind: 'repo', id: 'duplicate', reason: 'move-path-duplicate' }
      ]
    }
  })
})

beforeEach(() => {
  userDataPath = mkdtempSync(join(tmpdir(), 'wsl-move-delta-plan-'))
})
afterEach(() => {
  resetWslMoveDesktopRewriteStoresForTests()
  rmSync(userDataPath, { recursive: true, force: true })
})

const plan = (overrides: Partial<WslMovePlan> = {}): WslMovePlan => ({
  distro: 'Ubuntu',
  journalKey: wslMoveJournalKey('Ubuntu'),
  generation: 1,
  repoIds: ['repo-1'],
  folderWorkspaceIds: [],
  changed: [],
  removed: [],
  heldByHost: [],
  refused: [],
  ...overrides
})

const thePlanSourceOf = (thePlan: WslMovePlan) => ({
  kind: 'local-wsl' as const,
  distro: thePlan.distro,
  scopeRepoIds: thePlan.repoIds,
  scopeFolderWorkspaceIds: thePlan.folderWorkspaceIds,
  generation: thePlan.generation
})

// A manifest is only journalable signed exactly over the plan's scope and generation.
const manifestFor = (thePlan: WslMovePlan, migrationId = 'move-1'): MiodMigrationManifest => {
  const { manifestSha256: _unsigned, ...unsigned } = {
    ...cutover(
      migrationId,
      'prepared',
      {},
      { repoIds: thePlan.repoIds, folderWorkspaceIds: thePlan.folderWorkspaceIds },
      undefined,
      thePlan.distro
    ).manifest,
    source: thePlanSourceOf(thePlan)
  }
  return { ...unsigned, manifestSha256: computeMiodMigrationManifestSha256(unsigned) }
}

describe('journalWslMove', () => {
  it('journals the planned move at prepared, bound to its signed manifest', () => {
    const thePlan = plan()
    const written = journalWslMove({
      userDataPath,
      plan: thePlan,
      manifest: manifestFor(thePlan),
      destinationName: 'Ubuntu',
      automationsToReenable: ['auto-1'],
      initiator: 'user',
      focusBeforePause: {
        activeWorktreeId: 'repo-1::/home/dev/repo-1',
        activeWorkspaceKey: null,
        activeWorkspaceExecutionHostId: null
      },
      now: () => new Date('2026-01-05T00:00:00.000Z')
    })
    expect(written.phase).toBe('prepared')
    expect(written.startedAt).toBe('2026-01-05T00:00:00.000Z')
    expect(written.automationsToReenable).toEqual(['auto-1'])
    expect(written.initiator).toBe('user')
    expect(written.focusBeforePause?.activeWorktreeId).toBe('repo-1::/home/dev/repo-1')
    // The journal verifies the digest on write and reads the binding back.
    const [readBack] = listWslMoveCutovers(userDataPath)
    expect(readBack.migrationId).toBe('move-1')
    expect(readBack.manifestSha256).toBe(written.manifestSha256)
    expect(readBack.manifest.source).toEqual(thePlanSourceOf(thePlan))
  })

  it('keeps the paused focus only when it named a workspace', () => {
    const thePlan = plan()
    const written = journalWslMove({
      userDataPath,
      plan: thePlan,
      manifest: manifestFor(thePlan),
      destinationName: 'Ubuntu',
      focusBeforePause: {
        activeWorktreeId: null,
        activeWorkspaceKey: null,
        activeWorkspaceExecutionHostId: null
      }
    })
    expect(written.focusBeforePause).toBeUndefined()
  })

  it('extends the finished head as a delta and refuses a move that skips it', () => {
    seedWslMoveCutover(userDataPath, cutover('move-0', 'retained'))
    const unchained = plan({ generation: 2, repoIds: ['repo-3'] })
    expect(() =>
      journalWslMove({
        userDataPath,
        plan: unchained,
        manifest: manifestFor(unchained, 'move-3'),
        destinationName: 'Ubuntu'
      })
    ).toThrow('wsl_move_must_extend_its_chain')
    const delta = plan({
      supersedesMigrationId: 'move-0',
      destinationEnvironmentId: 'wsl:Ubuntu',
      generation: 2,
      repoIds: ['repo-2']
    })
    const written = journalWslMove({
      userDataPath,
      plan: delta,
      manifest: manifestFor(delta, 'move-2'),
      destinationName: 'Ubuntu'
    })
    expect(written.supersedesMigrationId).toBe('move-0')
    expect(
      listWslMoveCutoverChain(userDataPath, wslMoveJournalKey('Ubuntu')).map(
        (entry) => entry.migrationId
      )
    ).toEqual(['move-0', 'move-2'])
  })

  it('refuses a manifest whose scope or destination is not the plan', () => {
    expect(() =>
      journalWslMove({
        userDataPath,
        plan: plan(),
        manifest: manifestFor(plan({ repoIds: ['repo-2'] })),
        destinationName: 'Ubuntu'
      })
    ).toThrow('wsl_move_manifest_not_planned')
    expect(() =>
      journalWslMove({
        userDataPath,
        plan: plan({ destinationEnvironmentId: 'wsl:Debian' }),
        manifest: manifestFor(plan()),
        destinationName: 'Debian'
      })
    ).toThrow('wsl_move_manifest_not_planned')
    expect(listWslMoveCutovers(userDataPath)).toEqual([])
  })
})
