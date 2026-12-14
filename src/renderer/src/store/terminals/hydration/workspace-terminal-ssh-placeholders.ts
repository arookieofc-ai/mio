import type { Repo } from '../../../../../shared/repository/repo-types'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import {
  getRepoIdFromWorktreeId,
  splitWorktreeIdForFilesystem
} from '../../../../../shared/worktree/id'
import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  toSshExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { createWorktreePlaceholderBuckets } from './workspace-terminal-placeholder-buckets'
import { getIndexedReposById } from '../../repos/repository-catalog-index'

type PlaceholderOwner = Pick<Worktree, 'hostId' | 'runtimeOwnerEnvironmentId'>

/** Match listing stamps: server-proxied nested SSH repos need ssh:<target>, not runtime:, to remain visible under SSH selection. */
export function repoRowOwnerStamp(row: Repo): PlaceholderOwner {
  const host = parseExecutionHostId(getRepoExecutionHostId(row))
  const connectionId = row.connectionId?.trim()
  if (host?.kind === 'runtime') {
    return connectionId
      ? {
          hostId: toSshExecutionHostId(connectionId),
          runtimeOwnerEnvironmentId: host.environmentId
        }
      : { hostId: host.id }
  }
  // Why: a row whose explicit host disagrees with its connection is not evidence of either.
  return connectionId && host?.id === toSshExecutionHostId(connectionId) ? { hostId: host.id } : {}
}

/** Match listing host/proxy stamps; multi-host repo IDs stay unstamped rather than guessing a twin. */
export function addHydratedSshWorktreePlaceholders(
  repos: readonly Repo[],
  sourceWorktreesByRepo: Record<string, Worktree[]>,
  tabsByWorktree: Record<string, TerminalTab[]>
): Record<string, Worktree[]> {
  const worktreeBuckets = createWorktreePlaceholderBuckets(sourceWorktreesByRepo)
  for (const worktreeId of Object.keys(tabsByWorktree)) {
    const repoId = getRepoIdFromWorktreeId(worktreeId)
    const rows = getIndexedReposById(repos, repoId)
    if (!rows.some((repo) => repo.connectionId)) {
      continue
    }
    if (worktreeBuckets.has(repoId, worktreeId)) {
      continue
    }
    // Strip synthetic folder suffixes so the placeholder path remains a valid cwd.
    const path = splitWorktreeIdForFilesystem(worktreeId)?.worktreePath ?? ''
    const displayName = path.split(/[/\\]/).pop() || path
    const placeholder: Worktree = {
      id: worktreeId,
      repoId,
      ...(rows.length === 1 && rows[0].connectionId?.trim() ? repoRowOwnerStamp(rows[0]) : {}),
      displayName,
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
      path,
      head: '',
      branch: '',
      isBare: false,
      isMainWorktree: false
    }
    worktreeBuckets.append(repoId, placeholder)
  }
  return worktreeBuckets.finish()
}
