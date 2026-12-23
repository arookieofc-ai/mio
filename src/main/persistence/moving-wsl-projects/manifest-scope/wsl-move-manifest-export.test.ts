import { describe, expect, it } from 'vitest'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { parseMiodMigrationManifest } from '../../../../shared/miod-migration/miod-migration-manifest-validation'
import { assertMiodMigrationManifestDigest } from '../../../miod/migration/miod-migration-manifest-digest'
import {
  emptyDormantPayload,
  type MiodMigrationSourceDormantInspection
} from '../../migrating-miod-catalog/source/dormancy/miod-source-dormant-state'
import {
  exportWslMoveManifest,
  WslMoveScopeChangedError,
  type WslMoveManifestExportRequest,
  type WslMoveManifestExportStore
} from './wsl-move-manifest-export'

const UNC = '\\\\wsl.localhost\\Ubuntu'
const W = { letter: 'W', share: UNC }

const repo = (id: string, path: string, extra: Partial<Repo> = {}): Repo => ({
  id,
  path,
  displayName: id,
  badgeColor: '#000',
  addedAt: 0,
  ...extra
})

const folder = (id: string, folderPath: string): FolderWorkspace => ({
  id,
  projectGroupId: 'group',
  name: id,
  folderPath,
  linkedTask: null,
  comment: '',
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 0,
  createdAt: 0,
  updatedAt: 0
})

const zeroBlockedCounts = (): MiodMigrationSourceDormantInspection['blockedCounts'] => ({
  'worktree-metadata': 0,
  'worktree-lineage': 0,
  'workspace-lineage': 0,
  'workspace-session': 0,
  automation: 0,
  'automation-run': 0,
  'sparse-preset': 0,
  'retired-worktree-name': 0,
  'mobile-tab-selection': 0,
  'ui-routing': 0,
  'saved-port-forward': 0
})

const inspection = (
  overrides: Partial<MiodMigrationSourceDormantInspection> = {}
): MiodMigrationSourceDormantInspection => ({
  payload: emptyDormantPayload(),
  blockedCounts: zeroBlockedCounts(),
  blockedSessionItems: [],
  runningAutomationItems: [],
  leftBehindItems: [],
  automationsEnabledAtSource: [],
  inFlightAutomations: { automations: 0, runs: 0, runIds: [] },
  ...overrides
})

const request = (
  overrides: Partial<WslMoveManifestExportRequest> = {}
): WslMoveManifestExportRequest => ({
  migrationId: 'm1',
  now: () => new Date(0),
  distro: 'Ubuntu',
  destinationEnvironmentId: 'wsl:Ubuntu',
  generation: 1,
  repoIds: ['repo-1'],
  folderWorkspaceIds: [],
  ...overrides
})

function store(
  rows: { repos?: Repo[]; folderWorkspaces?: FolderWorkspace[] },
  dormant = inspection()
): WslMoveManifestExportStore {
  return {
    getRepos: () => rows.repos ?? [],
    getFolderWorkspaces: () => rows.folderWorkspaces ?? [],
    getProjectGroups: () => [],
    inspectMiodMigrationSourceDormantState: () => dormant
  }
}

const localRepo = repo('repo-1', `${UNC}\\home\\dev\\repo`)

describe('a WSL move export with an automation run in flight', () => {
  const running = (automations: number, runs: number, runIds: string[]) =>
    inspection({
      blockedCounts: { ...zeroBlockedCounts(), automation: automations, 'automation-run': runs },
      inFlightAutomations: { automations: 1, runs: 2, runIds }
    })

  it('waits on the run instead of refusing for the automation it holds back', () => {
    const result = exportWslMoveManifest(
      store({ repos: [localRepo] }, running(1, 2, ['run-live'])),
      request()
    )
    expect(result.blockers).toEqual([])
    expect(result.inFlightAutomationRunIds).toEqual(['run-live'])
  })

  it('still refuses an automation that can never move', () => {
    const result = exportWslMoveManifest(
      store({ repos: [localRepo] }, running(2, 3, ['run-live'])),
      request()
    )
    expect(result.blockers).toEqual([
      "1 automations can't move with this project yet.",
      "1 automation run history can't move with this project yet."
    ])
  })
})

describe('a WSL move export signing', () => {
  it('signs the parsed manifest deterministically for the same store state', () => {
    const first = exportWslMoveManifest(store({ repos: [localRepo] }), request())
    const second = exportWslMoveManifest(store({ repos: [localRepo] }), request())
    expect(second.manifest).toEqual(first.manifest)
    expect(first.manifest.manifestSha256).not.toBe('0'.repeat(64))
    // The journal and the host verify this digest over what they parse back.
    assertMiodMigrationManifestDigest(first.manifest)
    expect(() =>
      assertMiodMigrationManifestDigest({ ...first.manifest, migrationId: 'other' })
    ).toThrow('miod_migration_manifest_digest_mismatch')
  })

  it('re-parses to the same scope the source declares', () => {
    const { manifest } = exportWslMoveManifest(
      store({
        repos: [localRepo],
        folderWorkspaces: [folder('notes', `${UNC}\\home\\dev\\notes`)]
      }),
      request({ folderWorkspaceIds: ['notes'] })
    )
    const parsed = parseMiodMigrationManifest(manifest)
    expect(parsed.source).toEqual({
      kind: 'local-wsl',
      distro: 'Ubuntu',
      scopeRepoIds: ['repo-1'],
      scopeFolderWorkspaceIds: ['notes'],
      generation: 1
    })
  })
})

describe('a WSL move export scoping', () => {
  it('refuses a planned row that is gone or no longer local', () => {
    const remote = repo('repo-1', `${UNC}\\home\\dev\\repo`, { executionHostId: 'ssh:other' })
    for (const rows of [
      { repos: [] },
      { repos: [remote] },
      { repos: [repo('repo-1', 'C:\\src\\repo')] }
    ]) {
      try {
        exportWslMoveManifest(store(rows), request())
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(WslMoveScopeChangedError)
        expect((error as WslMoveScopeChangedError).missingIds).toEqual(['repo-1'])
      }
    }
  })

  it('takes the local row when another host registers the same id', () => {
    const remote = repo('repo-1', `${UNC}\\home\\dev\\repo`, { executionHostId: 'ssh:other' })
    const result = exportWslMoveManifest(store({ repos: [remote, localRepo] }), request())
    expect(result.manifest.payload.repositories).toHaveLength(1)
    expect(result.manifest.payload.repositories[0].executionHostId).toBeUndefined()
  })

  it("never exports this desktop's retained mark", () => {
    const retained = repo('repo-1', `${UNC}\\home\\dev\\repo`, {
      miodRetained: { migrationId: 'old-move', environmentId: 'wsl:Ubuntu' }
    })
    const { manifest } = exportWslMoveManifest(store({ repos: [retained] }), request())
    expect(manifest.payload.repositories[0]).not.toHaveProperty('miodRetained')
  })
})

describe('a WSL move export path rewrite', () => {
  it("exports UNC paths as the distro's Linux paths and keeps source worktree ids", () => {
    const result = exportWslMoveManifest(store({ repos: [localRepo] }), request())
    expect(result.manifest.payload.repositories[0].path).toBe('/home/dev/repo')
    expect(result.worktrees).toEqual([
      {
        sourceWorktreeId: `repo-1::${UNC}\\home\\dev\\repo`,
        destinationWorktreeId: 'repo-1::/home/dev/repo'
      }
    ])
    expect(result.workspaceIds).toEqual([`repo-1::${UNC}\\home\\dev\\repo`])
    expect(result.mappedDriveLetters).toEqual([])
  })

  it('exports a mapped-drive path through its share and journals only the letters it named', () => {
    const mapped = repo('app', 'W:\\home\\me\\App')
    const result = exportWslMoveManifest(
      store({ repos: [mapped] }),
      request({ repoIds: ['app'], mappedDrives: [W] })
    )
    expect(result.manifest.payload.repositories[0].path).toBe('/home/me/App')
    expect(result.worktrees).toEqual([
      { sourceWorktreeId: 'app::W:\\home\\me\\App', destinationWorktreeId: 'app::/home/me/App' }
    ])
    expect(result.mappedDriveLetters).toEqual(['W'])
  })

  it('names folder workspaces as the pty ids mint them', () => {
    const result = exportWslMoveManifest(
      store({
        repos: [localRepo],
        folderWorkspaces: [folder('notes', `${UNC}\\home\\dev\\notes`)]
      }),
      request({ folderWorkspaceIds: ['notes'] })
    )
    expect(result.workspaceKeys).toEqual([`repo-1::${UNC}\\home\\dev\\repo`, 'folder:notes'])
    expect(result.workspaceIds).toEqual(result.workspaceKeys)
  })
})
