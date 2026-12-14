import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import '../../../../../shared/mio-profiles/constants'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../../../shared/repository/appearance/repo-badge-color'
import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { repoRowOwnerStamp } from './workspace-terminal-ssh-placeholders'
import { createWorktreePlaceholderBuckets } from './workspace-terminal-placeholder-buckets'
import { getIndexedReposById } from '../../repos/repository-catalog-index'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { splitWorktreeIdForFilesystem } from '../../../../../shared/worktree/id'

export function getPathDisplayName(path: string, fallback: string): string {
  const normalized = path.trim().replace(/[\\/]+$/g, '')
  const basename = normalized.split(/[\\/]/).findLast(Boolean)?.trim()
  return basename || fallback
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
    const ownerRow = rows.find((repo) => getRepoExecutionHostId(repo) === hostId)
    const placeholder: Worktree = {
      id: worktreeId,
      repoId: parsed.repoId,
      ...(ownerRow ? repoRowOwnerStamp(ownerRow) : { hostId }),
      displayName: getPathDisplayName(parsed.worktreePath, parsed.repoId),
      comment: '',
      linkedIssue: null,
      linkedPR: null,
      linkedLinearIssue: null,
      linkedGitLabMR: null,
      linkedGitLabIssue: null,
      isArchived: false,
      isUnread: false,
      isPinned: false,
      sortOrder: 0,
      lastActivityAt: 0,
      path: parsed.worktreePath,
      head: '',
      branch: '',
      isBare: false,
      isMainWorktree: false
    }
    worktreeBuckets.append(parsed.repoId, placeholder)
  }
  return {
    repos: addedRepos.size ? [...repos, ...addedRepos.values()] : repos,
    worktreesByRepo: worktreeBuckets.finish()
  }
}
