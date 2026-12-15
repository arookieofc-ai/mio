import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDefaultPersistedState } from '../../../shared/mio-profiles/constants'
import type { PersistedState } from '../../../shared/mio-profiles/persisted-state-types'
import type { Repo } from '../../../shared/repository/repo-types'
import { composeWorktreeHostIdentity } from '../../../shared/worktree/host-qualified-identity'
import type { WorktreeMeta } from '../../../shared/worktree/meta-types'
import {
  findDeletedStaleWorktreeMeta,
  removeStillStaleWorktreeMeta,
  type StaleWorktreeMetaCandidate,
  WORKTREE_META_GC_GRACE_MS
} from './stale-worktree-meta-gc'

const NOW = 1 + WORKTREE_META_GC_GRACE_MS

function idleMeta(overrides: Partial<WorktreeMeta> = {}): WorktreeMeta {
  return {
    displayName: 'Payments rewrite',
    comment: 'ask Ana first',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    ...overrides
  }
}

function makeRepo(path: string): Repo {
  return {
    id: 'r1',
    path,
    displayName: 'repo',
    badgeColor: '#000',
    addedAt: 0
  }
}

function probePath(name: string): string {
  return join(process.platform === 'win32' ? 'C:\\workspace' : '/workspace', name)
}

function stateWithWorktrees(repoPath: string, worktreePaths: readonly string[]): PersistedState {
  const state = getDefaultPersistedState('/home/test')
  state.repos = [makeRepo(repoPath)]
  for (const path of worktreePaths) {
    state.worktreeMeta[`r1::${path}`] = idleMeta()
  }
  return state
}

describe('stale worktree metadata GC', () => {
  let root = ''

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mio-stale-worktree-meta-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('collects a missing worktree on a mounted volume with a live sibling', async () => {
    const repoPath = join(root, 'repo')
    const worktrees = join(root, 'worktrees')
    const livePath = join(worktrees, 'live')
    const gonePath = join(worktrees, 'gone')
    mkdirSync(repoPath, { recursive: true })
    mkdirSync(livePath, { recursive: true })
    const state = stateWithWorktrees(repoPath, [livePath, gonePath])

    const deleted = await findDeletedStaleWorktreeMeta(state, NOW)

    expect(deleted.map(({ key }) => key)).toEqual([`r1::${gonePath}`])
  })

  it('keeps names and notes while the repo drive is unplugged', async () => {
    const repoPath = join(root, 'unplugged-drive')
    const worktreePath = join(repoPath, 'linked')
    const key = `r1::${worktreePath}`
    const state = stateWithWorktrees(repoPath, [worktreePath])

    expect(await findDeletedStaleWorktreeMeta(state, NOW)).toEqual([])
    expect(state.worktreeMeta[key]).toMatchObject({
      displayName: 'Payments rewrite',
      comment: 'ask Ana first'
    })
  })

  it('keeps a missing worktree without a live sibling mount proof', async () => {
    const repoPath = join(root, 'repo')
    const worktrees = join(root, 'empty-mount')
    const worktreePath = join(worktrees, 'gone')
    mkdirSync(repoPath, { recursive: true })
    mkdirSync(worktrees, { recursive: true })
    const state = stateWithWorktrees(repoPath, [worktreePath])

    expect(await findDeletedStaleWorktreeMeta(state, NOW)).toEqual([])
  })

  it('keeps a worktree whose path is a dangling link to an ejected volume', async () => {
    const repoPath = join(root, 'repo')
    const worktrees = join(root, 'worktrees')
    const livePath = join(worktrees, 'live')
    const linkedPath = join(worktrees, 'feat')
    mkdirSync(repoPath, { recursive: true })
    mkdirSync(livePath, { recursive: true })
    symlinkSync(join(root, 'unplugged-drive', 'feat'), linkedPath, 'junction')
    const state = stateWithWorktrees(repoPath, [livePath, linkedPath])

    expect(await findDeletedStaleWorktreeMeta(state, NOW)).toEqual([])
  })

  it('keeps a stale row edited while the GC probes run', () => {
    const worktreePath = probePath('gone')
    const key = `r1::${worktreePath}`
    const state = stateWithWorktrees(probePath('repo'), [worktreePath])
    const meta = state.worktreeMeta[key]
    const repo = state.repos[0]
    const probed: StaleWorktreeMetaCandidate = { key, meta, repo, worktreePath }
    state.worktreeMeta[key] = idleMeta({ comment: 'edited while probing' })

    expect(removeStillStaleWorktreeMeta(state, [probed], NOW)).toEqual([])
    expect(state.worktreeMeta[key]?.comment).toBe('edited while probing')
  })

  it('drops the metadata and identity aliases of every removed row', () => {
    const state = getDefaultPersistedState('/home/test')
    const repo = makeRepo(probePath('repo'))
    state.repos = [repo]
    const aliases: Record<string, string[]> = {}
    const identityMeta: Record<string, WorktreeMeta> = {}
    state.worktreeIdentityAliases = aliases
    state.worktreeMetaByIdentity = identityMeta
    const keptKey = `r1::${probePath('kept')}`
    const rows = [
      { key: `r1::${probePath('gone-a')}`, id: 'id-a' },
      { key: `r1::${probePath('gone-b')}`, id: 'id-b' },
      { key: keptKey, id: 'id-kept' }
    ]
    const deleted: StaleWorktreeMetaCandidate[] = []
    for (const { key, id } of rows) {
      const meta = idleMeta()
      state.worktreeMeta[key] = meta
      aliases[composeWorktreeHostIdentity('local', key)] = [id]
      identityMeta[id] = meta
      if (key !== keptKey) {
        deleted.push({ key, meta, repo, worktreePath: key.slice('r1::'.length) })
      }
    }

    expect(removeStillStaleWorktreeMeta(state, deleted, NOW)).toEqual([
      `r1::${probePath('gone-a')}`,
      `r1::${probePath('gone-b')}`
    ])

    expect(Object.keys(state.worktreeMeta)).toEqual([keptKey])
    expect(Object.keys(aliases)).toEqual([composeWorktreeHostIdentity('local', keptKey)])
    expect(Object.keys(identityMeta)).toEqual(['id-kept'])
  })
})
