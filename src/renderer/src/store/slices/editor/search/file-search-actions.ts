import { shallow } from 'zustand/shallow'
import type { EditorGet, EditorSet } from '../types/editor-set-get'
import type { EditorSlice } from '../types/editor-slice'
import type { FileSearchWorktreeState } from '../types/file-search-worktree-state'
import { defaultFileSearchState } from './file-search-state'

export function createFileSearchActions(
  set: EditorSet,
  _get: EditorGet
): Pick<
  EditorSlice,
  | 'fileSearchStateByWorktree'
  | 'updateFileSearchState'
  | 'seedFileSearchQuery'
  | 'seedFileSearchIncludePattern'
  | 'consumeFileSearchSeedRequest'
  | 'toggleFileSearchCollapsedFile'
  | 'clearFileSearch'
> {
  function updateSearch(
    worktreeId: string,
    update: (current: FileSearchWorktreeState | undefined) => FileSearchWorktreeState | undefined
  ): void {
    set((s) => {
      const current = s.fileSearchStateByWorktree[worktreeId]
      const next = update(current)
      if (!next || next === current) {
        return s
      }
      return {
        fileSearchStateByWorktree: { ...s.fileSearchStateByWorktree, [worktreeId]: next }
      }
    })
  }

  function seedSearch(
    worktreeId: string,
    seed: { query: string } | { includePattern: string }
  ): void {
    updateSearch(worktreeId, (existing) => {
      const current = existing || defaultFileSearchState()
      return {
        ...current,
        ...seed,
        results: null,
        resultOwner: null,
        loading: false,
        error: null,
        collapsedFiles: new Set(),
        seedRequestId: (current.seedRequestId ?? 0) + 1
      }
    })
  }

  return {
    fileSearchStateByWorktree: {},
    updateFileSearchState: (worktreeId, updates) =>
      updateSearch(worktreeId, (existing) => {
        const next = { ...(existing || defaultFileSearchState()), ...updates }
        // Switching workspaces cancels the outgoing idle search; avoid notifying for a no-op.
        return existing && shallow(existing, next) ? existing : next
      }),
    seedFileSearchQuery: (worktreeId, query) => seedSearch(worktreeId, { query }),
    seedFileSearchIncludePattern: (worktreeId, includePattern) =>
      seedSearch(worktreeId, { includePattern }),
    consumeFileSearchSeedRequest: (worktreeId, seedRequestId) =>
      updateSearch(worktreeId, (current) => {
        if (!current || current.seedRequestId !== seedRequestId) {
          return current
        }
        const next = { ...current }
        delete next.seedRequestId
        return next
      }),
    toggleFileSearchCollapsedFile: (worktreeId, filePath) =>
      updateSearch(worktreeId, (current) => {
        if (!current) {
          return current
        }
        const collapsedFiles = new Set(current.collapsedFiles)
        if (collapsedFiles.has(filePath)) {
          collapsedFiles.delete(filePath)
        } else {
          collapsedFiles.add(filePath)
        }
        return { ...current, collapsedFiles }
      }),
    clearFileSearch: (worktreeId) =>
      updateSearch(worktreeId, (current) => {
        if (!current) {
          return current
        }
        return {
          ...current,
          query: '',
          results: null,
          resultOwner: null,
          loading: false,
          error: null,
          collapsedFiles: new Set()
        }
      })
  }
}
