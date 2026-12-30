import type { SidebarListModel, SidebarListModelArgs } from './sidebar-list-model'
import { selectDetectedWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { useSidebarExternalWorktreeCards } from './use-external-worktree-cards'
import { useSidebarHostVisibleScope } from './use-host-visible-scope'
import { useSidebarSectionRows } from './use-section-rows'
import { useSidebarWorktreeSortOrder } from './use-sort-order'
import { useMemo } from 'react'
import { indexWorktreesByIdentity, overlayWindowSectionRows } from './window-record-overlay'
import { useOrderHeldWhileEngaged, useProjectRecencyHeldWhileEngaged } from './use-order-hold'
import { useVisibleSidebarWorktrees } from './use-visible-worktrees'
import { useSidebarTextSearch } from './use-sidebar-text-search'

export function useWindowSidebarListModel(args: SidebarListModelArgs): SidebarListModel {
  const { filterState, sortBy, repoMap, repos, defaultHostId } = args
  const sortedIds = useOrderHeldWhileEngaged(
    useSidebarWorktreeSortOrder({ repoMap, sortBy }),
    sortBy
  )
  const {
    visibleWorktrees: baseVisibleWorktrees,
    pairedDeviceIdsByEnvironment,
    botListedWorktreeIdentities
  } = useVisibleSidebarWorktrees({
    catalog: args.catalog,
    filterState,
    sortBy,
    sortedIds,
    repoMap,
    worktreeLineageById: args.worktreeLineageById,
    defaultHostId,
    agentSendTargetWorktreeId: args.agentSendTargetWorktreeId
  })
  const textSearch = useSidebarTextSearch(
    baseVisibleWorktrees,
    repoMap,
    args.textQuery,
    args.collapsedGroups
  )
  const visibleWorktrees = textSearch.filteredWorktrees
  const visibleScope = useSidebarHostVisibleScope({
    filterState,
    defaultHostId,
    repos,
    projectGroups: args.projectGroups,
    folderWorkspaces: args.folderWorkspaces,
    pairedDeviceIdsByEnvironment,
    botListedWorktreeIdentities
  })
  const externalWorktreeCards = useSidebarExternalWorktreeCards({
    repos,
    visibleReposForRows: visibleScope.visibleReposForRows,
    detectedWorktreesByRepo: selectDetectedWorktreesByRepo(args.catalog),
    filterRepoIds: filterState.filterRepoIds
  })
  const { worktrees: worktreesForRows } = useProjectRecencyHeldWhileEngaged(
    useMemo(() => ({ worktrees: visibleWorktrees }), [visibleWorktrees]),
    args.projectOrderBy
  )
  const rawRowModel = useSidebarSectionRows({
    catalog: args.catalog,
    groupBy: args.groupBy,
    sortBy: args.sortBy,
    projectOrderBy: args.projectOrderBy,
    pinnedDisplayPolicy: args.pinnedDisplayPolicy,
    defaultHostId,
    allWorktrees: args.allWorktrees,
    worktrees: worktreesForRows,
    repos,
    repoMap,
    worktreeMap: args.worktreeMap,
    worktreeLineageById: args.worktreeLineageById,
    prCache: args.prCache,
    settings: args.settings,
    workspaceStatuses: args.workspaceStatuses,
    effectiveCollapsedGroups: textSearch.effectiveCollapsedGroups,
    agentSendTargetWorktreeId: args.agentSendTargetWorktreeId,
    projectGrouping: args.projectGrouping,
    visibleReposForRows: visibleScope.visibleReposForRows,
    visibleProjectGroupsForRows: visibleScope.visibleProjectGroupsForRows,
    visibleFolderWorkspacesForRows: visibleScope.visibleFolderWorkspacesForRows,
    importedWorktreesByRepo: externalWorktreeCards.importedWorktreesByRepo,
    newExternalWorktreesInboxByRepo: externalWorktreeCards.newExternalWorktreesInboxByRepo,
    filterRepoIds: filterState.filterRepoIds,
    visibleWorkspaceHostIds: filterState.visibleWorkspaceHostIds,
    workspaceHostScope: filterState.workspaceHostScope
  })
  const rowModel = useMemo(() => {
    if (worktreesForRows === visibleWorktrees) {
      return rawRowModel
    }
    return {
      ...rawRowModel,
      sectionRows: overlayWindowSectionRows(
        rawRowModel.sectionRows,
        indexWorktreesByIdentity(visibleWorktrees)
      )
    }
  }, [rawRowModel, visibleWorktrees, worktreesForRows])
  return {
    visibleWorktrees,
    visibleScope,
    externalWorktreeCards,
    rowModel,
    textSearchHitLimit: textSearch.textSearchHitLimit
  }
}
