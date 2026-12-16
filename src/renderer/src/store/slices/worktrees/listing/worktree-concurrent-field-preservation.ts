import type { Worktree } from '../../../../../../shared/worktree/types'
import { branchName } from '@/lib/source-control/branches/branch-name'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import {
  hasPendingManualOrderPersistence,
  isDisplayNamePersistencePending,
  isManualOrderPersistencePending
} from '../metadata/worktree-meta-persist'

function indexHostWorktreesById(
  worktrees: readonly Worktree[],
  matchesRefreshHost: (worktree: Worktree) => boolean
): Map<string, Worktree> {
  const byId = new Map<string, Worktree>()
  for (const worktree of worktrees) {
    if (matchesRefreshHost(worktree)) {
      byId.set(worktree.id, worktree)
    }
  }
  return byId
}

function keepDisplayName(incoming: Worktree, started: Worktree, latest: Worktree): boolean {
  if (isDisplayNamePersistencePending(incoming.id, latest.hostId)) {
    return true
  }
  if (
    incoming.displayName === started.displayName &&
    (latest.displayName !== started.displayName ||
      latest.displayNameMode !== started.displayNameMode)
  ) {
    return true
  }
  const pinned =
    latest.displayNameMode === 'fixed' ||
    (latest.displayNameMode === undefined && latest.cliProvenance?.kind === 'created-by-cli')
  if (incoming.displayNameMode !== undefined || !pinned) {
    return false
  }
  // Older hosts omit provenance; never let their re-derived label replace a pinned one.
  const branch = branchName(incoming.branch)
  return (
    incoming.displayName === branch ||
    (branch === '' && incoming.displayName === (incoming.path.split(/[\\/]/).pop() ?? ''))
  )
}

export function preserveConcurrentWorktreeFields<T extends Worktree>(
  incoming: readonly T[],
  requestStarted: readonly Worktree[] | undefined,
  current: readonly Worktree[] | undefined,
  matchesRefreshHost: (worktree: Worktree) => boolean
): T[] {
  if (!requestStarted || !current) {
    return [...incoming]
  }
  const sameSnapshot = requestStarted === current
  const checkOrder = !sameSnapshot || hasPendingManualOrderPersistence()
  const startedById = indexHostWorktreesById(requestStarted, matchesRefreshHost)
  const currentById = sameSnapshot
    ? startedById
    : indexHostWorktreesById(current, matchesRefreshHost)
  return incoming.map((worktree) => {
    const started = startedById.get(worktree.id)
    const latest = sameSnapshot ? started : currentById.get(worktree.id)
    if (!started || !latest) {
      return worktree
    }
    const keepOrder =
      checkOrder &&
      worktree.manualOrder !== latest.manualOrder &&
      (started.manualOrder !== latest.manualOrder ||
        isManualOrderPersistencePending(worktree.id, latest.hostId ?? LOCAL_EXECUTION_HOST_ID))
    const keepName = keepDisplayName(worktree, started, latest)
    if (!keepOrder && !keepName) {
      return worktree
    }
    const preserved = { ...worktree }
    if (keepOrder) {
      preserved.manualOrder = latest.manualOrder
    }
    if (keepName) {
      preserved.displayName = latest.displayName
      preserved.displayNameMode = latest.displayNameMode
    }
    return preserved
  })
}
