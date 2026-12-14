import type { Worktree } from '../../../../../shared/worktree/types'
import { recordDraft } from '../../record-transitions/keyed-record-transitions'

export function createWorktreePlaceholderBuckets(source: Record<string, Worktree[]>): {
  has: (repoId: string, worktreeId: string) => boolean
  append: (repoId: string, worktree: Worktree) => void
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
    append(repoId, worktree) {
      const worktreeIds = getWorktreeIds(repoId)
      if (worktreeIds.has(worktree.id)) {
        return
      }
      let bucket = draft.get(repoId)
      if (!bucket || bucket === source[repoId]) {
        bucket = bucket?.slice() ?? []
        draft.set(repoId, bucket)
      }
      bucket.push(worktree)
      worktreeIds.add(worktree.id)
    },
    finish: draft.finish
  }
}
