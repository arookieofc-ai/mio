import { useMemo, useSyncExternalStore } from 'react'
import type { AppState } from '@/store/types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { indexHiddenProjects } from '../../../../../../shared/project/catalog/hidden-projects'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { getEmptyProjectPlaceholderRepoIds } from '../../../../../../shared/sidebar-list/catalog/empty-project-placeholder-repos'
import type { WorktreeGroupBy } from '../../../../../../shared/sidebar-list/row-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import {
  readHiddenVmCheckouts,
  subscribeHiddenVmCheckouts
} from '@/runtime/ephemeral-vm/vm-create-hidden-checkouts'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { shareWorktreeLocations } from '@/lib/workspace/ownership/worktree-catalog-locations'
import { hasVisibleActivityChange } from './compute-visible-worktrees'

type PlaceholderInputs = Parameters<typeof getEmptyProjectPlaceholderRepoIds>[0]

function createPlaceholderSelector(
  inputs: Omit<PlaceholderInputs, 'worktreesByRepo' | 'visibleWorktrees'>
) {
  type Catalog = Record<string, Worktree[]>
  let previous: { catalog: Catalog; visible: readonly Worktree[]; ids: Set<string> } | undefined
  return (catalog: Catalog, visible: readonly Worktree[]) => {
    if (
      previous &&
      shareWorktreeLocations(previous.catalog, catalog) &&
      (previous.visible === visible || hasVisibleActivityChange(previous.visible, visible))
    ) {
      previous.catalog = catalog
      previous.visible = visible
      return previous.ids
    }
    const ids = getEmptyProjectPlaceholderRepoIds({
      ...inputs,
      worktreesByRepo: catalog,
      visibleWorktrees: visible
    })
    previous = { catalog, visible, ids }
    return ids
  }
}

/** Repos that get an empty project header; hidden ones never do, and a filter naming only hidden ones is ignored. */
export function useEmptyProjectPlaceholderRepoIds(args: {
  catalog: Pick<AppState, 'worktreesByRepo'>
  groupBy: WorktreeGroupBy
  /** Every loaded repo row: decides which filter ids still name a listed project. */
  repos: readonly Repo[]
  visibleRepos: readonly Repo[]
  visibleWorktrees: readonly Worktree[]
  filterRepoIds: readonly string[]
  defaultHostId: ExecutionHostId
}): Set<string> {
  const { groupBy, repos, visibleRepos, visibleWorktrees, filterRepoIds, defaultHostId } = args
  const worktreesByRepo = selectWorktreesByRepo(args.catalog)
  const hiddenVmCheckouts = useSyncExternalStore(subscribeHiddenVmCheckouts, readHiddenVmCheckouts)
  const selectPlaceholders = useMemo(
    () =>
      createPlaceholderSelector({
        groupBy,
        repos: visibleRepos,
        filterRepoIds,
        hiddenProjects: indexHiddenProjects(repos, defaultHostId),
        pendingVmRepoIds: hiddenVmCheckouts.repoIds
      }),
    [groupBy, repos, visibleRepos, filterRepoIds, defaultHostId, hiddenVmCheckouts]
  )
  return selectPlaceholders(worktreesByRepo, visibleWorktrees)
}
