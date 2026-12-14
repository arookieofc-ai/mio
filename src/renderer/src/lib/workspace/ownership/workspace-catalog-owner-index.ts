import type { Worktree } from '../../../../../shared/worktree/types'
import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

export function buildCatalogOwnerIndex<
  T extends { id: string; connectionId?: string | null; executionHostId?: string | null }
>(
  records: readonly T[]
): ReadonlyMap<string, { kind: 'resolved'; owner: T } | { kind: 'ambiguous' }> {
  const next = new Map<string, { kind: 'resolved'; owner: T } | { kind: 'ambiguous' }>()
  for (const record of records) {
    const id = record.id
    const hostId = getRepoExecutionHostId(record)
    const current = next.get(id)
    if (!current) {
      next.set(id, { kind: 'resolved', owner: record })
    } else if (current.kind === 'resolved' && getRepoExecutionHostId(current.owner) !== hostId) {
      next.set(id, { kind: 'ambiguous' })
    }
    next.set(`${id}\0${hostId}`, {
      kind: 'resolved',
      owner: record
    })
  }
  return next
}

type WorktreeOwner = Pick<Worktree, 'repoId' | 'hostId' | 'runtimeOwnerEnvironmentId'>

export function sameWorktreeOwner(left: WorktreeOwner, right: WorktreeOwner): boolean {
  return (
    left.repoId === right.repoId &&
    (left.hostId ?? null) === (right.hostId ?? null) &&
    (left.runtimeOwnerEnvironmentId?.trim() || null) ===
      (right.runtimeOwnerEnvironmentId?.trim() || null)
  )
}

export function worktreeOwnerHostIds(owner: WorktreeOwner): ExecutionHostId[] {
  const physicalHostId = parseExecutionHostId(owner.hostId)?.id
  const runtimeEnvironmentId = owner.runtimeOwnerEnvironmentId?.trim()
  if (!runtimeEnvironmentId) {
    return [physicalHostId ?? 'local']
  }
  const runtimeHostId = toRuntimeExecutionHostId(runtimeEnvironmentId)
  // Why: paired HUB worktrees need logical-runtime lookup without losing their physical SSH route.
  return physicalHostId && physicalHostId !== runtimeHostId
    ? [physicalHostId, runtimeHostId]
    : [runtimeHostId]
}

export function worktreeOwnerMatchesHost(
  owner: WorktreeOwner,
  executionHostId: ExecutionHostId
): boolean {
  const physicalHostId = parseExecutionHostId(owner.hostId)?.id
  const runtimeEnvironmentId = owner.runtimeOwnerEnvironmentId?.trim()
  if (!runtimeEnvironmentId) {
    return (physicalHostId ?? 'local') === executionHostId
  }
  const runtimeHostId = toRuntimeExecutionHostId(runtimeEnvironmentId)
  return (
    executionHostId === runtimeHostId ||
    (physicalHostId !== undefined && executionHostId === physicalHostId)
  )
}
