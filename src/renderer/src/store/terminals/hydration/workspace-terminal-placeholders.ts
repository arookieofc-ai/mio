import { getRuntimePathBasename } from '../../../../../shared/file-access/cross-platform-path'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import '../../../../../shared/mio-profiles/constants'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../../../shared/repository/appearance/repo-badge-color'
import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { repoRowOwnerStamp, type PlaceholderOwner } from './workspace-terminal-ssh-placeholders'
import { createWorktreePlaceholderBuckets } from './workspace-terminal-placeholder-buckets'
import { getIndexedReposById } from '../../repos/repository-catalog-index'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { splitWorktreeIdForFilesystem } from '../../../../../shared/worktree/id'

export function getPathDisplayName(path: string, fallback: string): string {
  return getRuntimePathBasename(path.trim()).trim() || fallback
}

export function buildRuntimeSessionPlaceholders({
  repos,
  runtimeHostIdByWorkspaceSessionKey,
  worktreesByRepo
}: {
  repos: readonly Repo[]
  runtimeHostIdByWorkspaceSessionKey: Record<string, ExecutionHostId>
  worktreesByRepo: Record<string, Worktree[]>
}): {
  repos: readonly Repo[]
  worktreesByRepo: Record<string, Worktree[]>
} {
  let lastRepoId: string | undefined
  let lastHostId: ExecutionHostId | undefined
  let owner: PlaceholderOwner = {}
  const addedRepos = new Map<string, Repo>()
  const worktreeBuckets = createWorktreePlaceholderBuckets(worktreesByRepo)
  for (const workspaceSessionKey of Object.keys(runtimeHostIdByWorkspaceSessionKey)) {
    const hostId = runtimeHostIdByWorkspaceSessionKey[workspaceSessionKey]
    if (parseExecutionHostId(hostId)?.kind !== 'runtime') {
      continue
    }
    const workspaceScope = parseWorkspaceKey(workspaceSessionKey)
    if (workspaceScope?.type === 'folder') {
      continue
    }
    const worktreeId =
      workspaceScope?.type === 'worktree' ? workspaceScope.worktreeId : workspaceSessionKey
    // Strip ::workspace:<uuid> so Git receives a real cwd.
    const parsed = splitWorktreeIdForFilesystem(worktreeId)
    if (!parsed) {
      continue
    }
    const rows = getIndexedReposById(repos, parsed.repoId)
    if (rows.length === 0 && !addedRepos.has(parsed.repoId)) {
      // Why: remote catalogs load after hydration but host-split session writes need owner metadata; skip if the repo id already exists to avoid duplicates.
      addedRepos.set(parsed.repoId, {
        id: parsed.repoId,
        path: parsed.worktreePath,
        displayName: getPathDisplayName(parsed.worktreePath, parsed.repoId),
        badgeColor: DEFAULT_REPO_BADGE_COLOR,
        addedAt: 0,
        connectionId: null,
        executionHostId: hostId
      })
    }
    if (worktreeBuckets.has(parsed.repoId, worktreeId)) {
      continue
    }
    if (lastRepoId !== parsed.repoId || lastHostId !== hostId) {
      const ownerRow = rows.find((repo) => getRepoExecutionHostId(repo) === hostId)
      owner = ownerRow ? repoRowOwnerStamp(ownerRow) : { hostId }
      lastRepoId = parsed.repoId
      lastHostId = hostId
    }
    const displayName = getPathDisplayName(parsed.worktreePath, parsed.repoId)
    worktreeBuckets.append(
      { id: worktreeId, repoId: parsed.repoId, ...owner },
      parsed.worktreePath,
      displayName
    )
  }
  return {
    repos: addedRepos.size ? [...repos, ...addedRepos.values()] : repos,
    worktreesByRepo: worktreeBuckets.finish()
  }
}
