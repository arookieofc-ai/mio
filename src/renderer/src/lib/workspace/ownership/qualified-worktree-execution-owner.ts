import type { Worktree } from '../../../../../shared/worktree/types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  resolveWorktreeExecutionHost,
  type ExecutionHostOwnerRow
} from '../../../../../shared/execution-host/worktree-execution-host-resolution'
import {
  findIndexedWorktreeOwnerForHost,
  resolveIndexedWorktreeOwner
} from './worktree-runtime-owner-index'
import { worktreeOwnerHostIds } from './workspace-catalog-owner-index'
import { getIndexedRepoExecutionHostLookup } from './repo-owner-index'
import { isExecutionHostAliasForWorktree } from './worktree-execution-host-alias'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'

type WorktreeOwnerRow = Pick<Worktree, 'id' | 'repoId' | 'hostId' | 'runtimeOwnerEnvironmentId'>

/** A paired runtime and its physical SSH host can serve the same qualified workspace. */
export function isExecutionHostForWorktree(
  state: {
    worktreesByRepo?: Record<string, readonly WorktreeOwnerRow[]>
    repos?: readonly ExecutionHostOwnerRow[]
  },
  worktreeId: string,
  worktreeHostId: ExecutionHostId,
  executionHostId: ExecutionHostId | 'foreign' | null
): boolean {
  if (executionHostId === worktreeHostId) {
    return true
  }
  if (!executionHostId || executionHostId === 'foreign') {
    return false
  }
  const owner = resolveQualifiedWorktreeExecutionOwner(
    selectWorktreesByRepo(state),
    state.repos,
    worktreeId,
    worktreeHostId
  )
  return (
    owner !== null &&
    isExecutionHostAliasForWorktree(executionHostId, {
      ...owner.worktree,
      hostId:
        owner.worktree.hostId ??
        (owner.worktree.runtimeOwnerEnvironmentId?.trim() ? undefined : owner.hostId)
    })
  )
}

/** Qualify legacy repo proof without changing the raw index's absent-host compatibility rule. */
export function resolveQualifiedWorktreeExecutionOwner<W extends WorktreeOwnerRow>(
  worktreesByRepo: Record<string, readonly W[]> | undefined,
  repos: readonly ExecutionHostOwnerRow[] | undefined,
  worktreeId: string,
  hostId?: ExecutionHostId | null
) {
  const indexed = resolveIndexedWorktreeOwner(worktreesByRepo, worktreeId)
  const worktree =
    indexed.kind === 'resolved'
      ? indexed.owner
      : hostId && indexed.kind === 'ambiguous'
        ? findIndexedWorktreeOwnerForHost(worktreesByRepo, worktreeId, hostId)
        : null
  if (!worktree) {
    return null
  }
  const lookup = getIndexedRepoExecutionHostLookup(repos)
  const runtimeHosts = worktree.runtimeOwnerEnvironmentId?.trim()
    ? worktreeOwnerHostIds(worktree)
    : undefined
  const owner = resolveWorktreeExecutionHost(lookup, {
    repoId: worktree.repoId,
    hostId: runtimeHosts ? runtimeHosts[0] : worktree.hostId
  })
  if (
    owner.kind !== 'resolved' ||
    (hostId && (runtimeHosts ? !runtimeHosts.includes(hostId) : owner.hostId !== hostId))
  ) {
    return null
  }
  const selectedOwner =
    hostId && hostId !== owner.hostId
      ? resolveWorktreeExecutionHost(lookup, { repoId: worktree.repoId, hostId })
      : owner
  return selectedOwner.kind === 'resolved' ? { ...selectedOwner, worktree } : null
}
