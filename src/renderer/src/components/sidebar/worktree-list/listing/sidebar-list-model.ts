import type { AppState } from '@/store/types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { ProjectGroupingModel } from '../../../../../../shared/sidebar-list/sections/project-section-grouping'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { ProjectOrderBy } from '../../../../../../shared/ui-chrome/ui-chrome-types'
import type {
  ImportedWorktreesCardCandidate,
  NewExternalWorktreesInboxCandidate,
  PinnedWorktreeDisplayPolicy,
  WorktreeGroupBy
} from '../../../../../../shared/sidebar-list/row-types'
import type { WorkspaceSortBy as SortBy } from '../../../../../../shared/workspace-view/workspace-row-sort'
import type { WorkspaceStatusDefinition, Worktree } from '../../../../../../shared/worktree/types'
import type { WorktreeLineage } from '../../../../../../shared/worktree/lineage-types'
import type { SidebarWorktreeFilters } from './use-filters'
import type { useSidebarExternalWorktreeCards } from './use-external-worktree-cards'
import type { useSidebarHostVisibleScope } from './use-host-visible-scope'
import type { useSidebarSectionRows } from './use-section-rows'

export type SidebarRowContext = {
  groupBy: WorktreeGroupBy
  pinnedDisplayPolicy: PinnedWorktreeDisplayPolicy
  defaultHostId: ExecutionHostId
  workspaceStatuses: readonly WorkspaceStatusDefinition[]
  repoMap: Map<string, Repo>
  worktreeMap: Map<string, Worktree>
  worktreeLineageById: Record<string, WorktreeLineage>
  prCache: AppState['prCache'] | null
}

type SidebarListingContext = SidebarRowContext & {
  sortBy: SortBy
  projectOrderBy: ProjectOrderBy
  settings: AppState['settings']
  repos: readonly Repo[]
  projectGrouping: ProjectGroupingModel
}

export type SidebarListModelArgs = SidebarListingContext & {
  filterState: SidebarWorktreeFilters['filterState']
  collapsedGroups: Set<string>
  allWorktrees: readonly Worktree[]
  projectGroups: readonly ProjectGroup[]
  folderWorkspaces: readonly FolderWorkspace[]
  detectedWorktreesByRepo: AppState['detectedWorktreesByRepo']
  agentSendTargetWorktreeId: string | null
  /** Session-local text query; blank means no filtering. */
  textQuery?: string
}

export type SidebarListModel = {
  visibleWorktrees: Worktree[]
  visibleScope: ReturnType<typeof useSidebarHostVisibleScope>
  externalWorktreeCards: ReturnType<typeof useSidebarExternalWorktreeCards>
  rowModel: ReturnType<typeof useSidebarSectionRows>
  /** True while a text query matches more rows than the capped slice shows. */
  textSearchHitLimit: boolean
}

export type SectionRowsArgs = SidebarListingContext & {
  agentSendTargetWorktreeId?: string | null
  worktrees: Worktree[]
  effectiveCollapsedGroups: Set<string>
  visibleReposForRows: readonly Repo[]
  visibleProjectGroupsForRows: readonly ProjectGroup[]
  visibleFolderWorkspacesForRows: readonly FolderWorkspace[]
  importedWorktreesByRepo: ReadonlyMap<string, ImportedWorktreesCardCandidate>
  newExternalWorktreesInboxByRepo: ReadonlyMap<string, NewExternalWorktreesInboxCandidate>
  filterRepoIds: readonly string[]
  visibleWorkspaceHostIds: readonly ExecutionHostId[] | null
  workspaceHostScope: AppState['workspaceHostScope']
}
