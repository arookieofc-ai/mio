import type { StoreApi } from 'zustand'
import type { AppState } from '../../../types'

type GenerationRecord = {
  context: { worktreeId: string | null; worktreePath: string }
}

export function generationWorktreeKey(
  worktreeId: string | null | undefined,
  worktreePath: string | null | undefined
): string | null {
  if (worktreeId) {
    return worktreeId
  }
  return worktreePath?.trim() ? worktreePath : null
}

export function createGenerationActions<T extends GenerationRecord>(
  set: StoreApi<AppState>['setState'],
  sequence: 'commitMessageGenerationRequestSeq' | 'pullRequestGenerationRequestSeq',
  read: (state: AppState) => Record<string, T>,
  patch: (records: Record<string, T>) => Partial<AppState>
) {
  return {
    allocateRequestId() {
      let requestId = 0
      set((state) => {
        requestId = state[sequence] + 1
        return { [sequence]: requestId }
      })
      return requestId
    },
    setRecord(key: string, record: T) {
      return set((state) => patch({ ...read(state), [key]: record }))
    },
    updateRecord(key: string, updater: (record: T | null) => T | null) {
      return set((state) => {
        const next = updater(read(state)[key] ?? null)
        return next ? patch({ ...read(state), [key]: next }) : state
      })
    },
    pruneRecords(liveWorktreeKeys: ReadonlySet<string>) {
      return set((state) => {
        let changed = false
        const kept: Record<string, T> = {}
        for (const [key, record] of Object.entries(read(state))) {
          const worktreeKey = generationWorktreeKey(
            record.context.worktreeId,
            record.context.worktreePath
          )
          if (worktreeKey && liveWorktreeKeys.has(worktreeKey)) {
            kept[key] = record
          } else {
            changed = true
          }
        }
        return changed ? patch(kept) : state
      })
    }
  }
}
