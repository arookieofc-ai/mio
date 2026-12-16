import type { Worktree } from '../../../../../shared/worktree/types'
import { recordDraft } from '../../record-transitions/keyed-record-transitions'

type PlaceholderIdentity = Pick<Worktree, 'id' | 'repoId' | 'hostId' | 'runtimeOwnerEnvironmentId'>

export function createWorktreePlaceholderBuckets(source: Record<string, Worktree[]>): {
  has: (repoId: string, worktreeId: string) => boolean
  append: (identity: PlaceholderIdentity, path: string, displayName: string) => void
  finish: () => Record<string, Worktree[]>
} {
  const draft = recordDraft(source)
  const worktreeIdsByRepo = new Map<string, Set<string>>()

  function getWorktreeIds(repoId: string): Set<string> {
    let worktreeIds = worktreeIdsByRepo.get(repoId)
    if (!worktreeIds) {
      worktreeIds = new Set(draft.get(repoId)?.map((worktree) => worktree.id))
      worktreeIdsByRepo.set(repoId, worktreeIds)
    }
    return worktreeIds
  }

  return {
    has(repoId, worktreeId) {
      return getWorktreeIds(repoId).has(worktreeId)
    },
    append(identity, path, displayName) {
      const { repoId, id } = identity
      const worktreeIds = getWorktreeIds(repoId)
      if (worktreeIds.has(id)) {
        return
      }
      let bucket = draft.get(repoId)
      if (!bucket || bucket === source[repoId]) {
        bucket = bucket?.slice() ?? []
        draft.set(repoId, bucket)
      }
      bucket.push({
        ...identity,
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
      })
      worktreeIds.add(id)
    },
    finish: draft.finish
  }
}
