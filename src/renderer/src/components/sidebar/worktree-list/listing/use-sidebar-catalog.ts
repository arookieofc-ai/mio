import { useSyncExternalStore } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { sameWorkspaceDataExceptActivity } from '@/store/workspaces/catalog/workspace-activity-revision'
import {
  selectDetectedWorktreesByRepo,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

const RECENT_PROJECT_BATCH_MS = 16

function subscribeSidebarCatalog(notify: () => void) {
  let pending: ReturnType<typeof setTimeout> | undefined
  function flush() {
    clearTimeout(pending)
    pending = undefined
    notify()
  }
  function flushPending() {
    if (pending !== undefined) {
      flush()
    }
  }
  const unsubscribe = useAppStore.subscribe((state, previous) => {
    const rows = selectWorktreesByRepo(state)
    const detected = selectDetectedWorktreesByRepo(state)
    const priorRows = selectWorktreesByRepo(previous)
    const priorDetected = selectDetectedWorktreesByRepo(previous)
    if (rows === priorRows && detected === priorDetected) {
      if (
        state.groupBy !== previous.groupBy ||
        state.projectOrderBy !== previous.projectOrderBy ||
        state.sortBy !== previous.sortBy
      ) {
        flushPending()
      }
      return
    }
    if (
      state.groupBy === 'repo' &&
      state.projectOrderBy === 'recent' &&
      state.sortBy !== 'manual' &&
      !document.hidden &&
      sameWorkspaceDataExceptActivity(priorRows, rows) &&
      sameWorkspaceDataExceptActivity(priorDetected, detected)
    ) {
      pending ??= setTimeout(flush, RECENT_PROJECT_BATCH_MS)
      return
    }
    flush()
  })
  document.addEventListener('visibilitychange', flushPending)
  return () => {
    unsubscribe()
    clearTimeout(pending)
    document.removeEventListener('visibilitychange', flushPending)
  }
}

export function useSidebarCatalog() {
  const select = useShallow((state: AppState) => ({
    worktreesByRepo: selectWorktreesByRepo(state),
    detectedWorktreesByRepo: selectDetectedWorktreesByRepo(state)
  }))
  const read = () => select(useAppStore.getState())
  return useSyncExternalStore(subscribeSidebarCatalog, read, read)
}
