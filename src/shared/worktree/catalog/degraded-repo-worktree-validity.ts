import type { Repo } from '../../repository/repo-types'
import type { WorkspaceSessionState } from '../../workspace-session/workspace-session-state-types'
import type { DetectedWorktreeListResult, Worktree } from '../types'
import { parseWorkspaceKey } from '../../workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../id'

type WorktreeValidityCatalog = {
  repos: readonly Pick<Repo, 'id'>[]
  worktreesByRepo: Readonly<Record<string, readonly Pick<Worktree, 'id'>[]>>
  detectedWorktreesByRepo?: Readonly<
    Record<string, Pick<DetectedWorktreeListResult, 'authoritative'> | undefined>
  >
}

export function collectPersistedWorktreeIdsForSessionHydration(
  session: WorkspaceSessionState
): Set<string> {
  const persistedWorktreeIds = new Set<string>()
  for (const worktreeId of Object.keys(session.tabsByWorktree)) {
    persistedWorktreeIds.add(worktreeId)
  }
  for (const worktreeId of Object.keys(session.unifiedTabs ?? {})) {
    persistedWorktreeIds.add(worktreeId)
  }
  for (const worktreeId of Object.keys(session.openFilesByWorktree ?? {})) {
    persistedWorktreeIds.add(worktreeId)
  }
  for (const worktreeId of Object.keys(session.browserTabsByWorktree ?? {})) {
    persistedWorktreeIds.add(worktreeId)
  }
  return persistedWorktreeIds
}

export function buildValidWorktreeIdsForSessionHydration(
  catalog: WorktreeValidityCatalog,
  persistedWorktreeIds: Iterable<string>
): Set<string> {
  const worktreesByRepo = catalog.worktreesByRepo
  const detectedWorktreesByRepo = catalog.detectedWorktreesByRepo
  const validWorktreeIds = new Set<string>()
  for (const repoId in worktreesByRepo) {
    if (!Object.hasOwn(worktreesByRepo, repoId)) {
      continue
    }
    for (const worktree of worktreesByRepo[repoId]) {
      validWorktreeIds.add(worktree.id)
    }
  }

  let knownRepoIds: Set<string> | undefined
  for (const worktreeId of persistedWorktreeIds) {
    if (validWorktreeIds.has(worktreeId) || parseWorkspaceKey(worktreeId)?.type === 'folder') {
      continue
    }
    const repoId = getRepoIdFromWorktreeId(worktreeId)
    const authoritative = detectedWorktreesByRepo?.[repoId]?.authoritative
    // A failed scan cannot prove deletion; loaded rows or authoritative scans can (#1158).
    if (
      (authoritative &&
        detectedWorktreesByRepo &&
        Object.hasOwn(detectedWorktreesByRepo, repoId)) ||
      (authoritative !== false &&
        Object.hasOwn(worktreesByRepo, repoId) &&
        worktreesByRepo[repoId].length > 0)
    ) {
      continue
    }
    knownRepoIds ??= new Set(catalog.repos.map((repo) => repo.id))
    if (knownRepoIds.has(repoId)) {
      validWorktreeIds.add(worktreeId)
    }
  }

  return validWorktreeIds
}
