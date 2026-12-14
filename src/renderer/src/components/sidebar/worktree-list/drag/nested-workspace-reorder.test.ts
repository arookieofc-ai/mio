import { expect, it } from 'vitest'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getReorderUnnestRows } from './worktree-lineage-drag-drop'

it('un-nests only the same-id copy dropped outside its own parent', () => {
  const kept: Pick<Worktree, 'id' | 'hostId'> = { id: 'C', hostId: 'ssh:a' }
  const left: Pick<Worktree, 'id' | 'hostId'> = { id: 'C', hostId: 'ssh:b' }
  const parentOf = new Map<string, string>([
    [getWorktreeHostIdentity(kept), 'parent-a'],
    [getWorktreeHostIdentity(left), 'parent-b']
  ])
  const rows = getReorderUnnestRows({
    legacyIds: ['C'],
    pickedCopies: [kept, left],
    sourceGroupIdentities: [...parentOf.keys()],
    folderParentOf: () => undefined,
    workspaceParentOf: (identity) => parentOf.get(identity),
    keepsParent: (parent) => parent === 'parent-a'
  })
  expect(rows).toEqual([left])
})
