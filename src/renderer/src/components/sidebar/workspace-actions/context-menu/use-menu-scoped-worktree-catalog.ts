import { useSyncExternalStore } from 'react'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import {
  getIndexedAllWorktrees,
  getIndexedWorktreeMap
} from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import {
  CLOSED_MENU_FIELDS,
  EMPTY_REPO_MAP,
  EMPTY_WORKTREE_MAP,
  EMPTY_WORKTREES
} from './worktree-context-menu-policy'

const subscribeNothing = (): (() => void) => () => {}

export function useMenuScopedValue<Value, Closed>(
  menuOpen: boolean,
  select: (state: AppState) => Value,
  closed: Closed
): Value | Closed {
  return useSyncExternalStore(
    menuOpen ? useAppStore.subscribe : subscribeNothing,
    () => (menuOpen ? select(useAppStore.getState()) : closed),
    () => (menuOpen ? select(useAppStore.getInitialState()) : closed)
  )
}

export function useMenuScopedField<Value>(
  menuOpen: boolean,
  select: (fields: typeof CLOSED_MENU_FIELDS) => Value
): Value {
  return useMenuScopedValue(menuOpen, select, select(CLOSED_MENU_FIELDS))
}

export function useMenuScopedWorktreeCatalog(menuOpen: boolean) {
  const repos = useMenuScopedValue(menuOpen, (state) => state.repos, null)
  const worktrees = useMenuScopedValue(menuOpen, (state) => selectWorktreesByRepo(state), null)
  const repoMap = repos ? getIndexedRepoMap(repos) : EMPTY_REPO_MAP
  const worktreeMap = worktrees ? getIndexedWorktreeMap(worktrees) : EMPTY_WORKTREE_MAP
  const allWorktrees = worktrees ? getIndexedAllWorktrees(worktrees) : EMPTY_WORKTREES
  return { repoMap, worktreeMap, allWorktrees }
}
