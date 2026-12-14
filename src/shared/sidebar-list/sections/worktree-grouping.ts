import type { Repo } from '../../repository/repo-types'
import type { ProjectOrderBy } from '../../ui-chrome/ui-chrome-types'
import type { WorkspaceStatusDefinition, Worktree } from '../../worktree/types'
import { getWorktreeHostIdentity } from '../../worktree/host-qualified-identity'
import {
  getWorkspaceStatus,
  getWorkspaceStatusGroupKey
} from '../../workspace/status/workspace-statuses'
import {
  compareFolderWorkspacesForDisplay,
  getFolderWorkspaceLaneKey,
  type RenderableFolderWorkspace
} from '../folders/folder-workspace-lanes'
import './group-keys'
import { PR_GROUP_ORDER, getPRLaneKey } from '../../workspace-view/workspace-pr-groups'
import type { OrderedGroupEntry, WorktreeGroupEntry } from './worktree-group-entry'
import { buildProjectSections, type ProjectGroupingIndex } from './project-section-grouping'
import { orderProjectSections } from './project-section-order'
import type {
  ImportedWorktreesCardCandidate,
  NewExternalWorktreesInboxCandidate,
  PendingCreationRef,
  SidebarPRGroupReader,
  WorktreeGroupBy
} from '../row-types'

const EMPTY_NOTICE_REPOS: readonly (readonly [string, Repo])[] = []

export type SidebarGroupOrdering = {
  groupBy: WorktreeGroupBy
  repoMap: Map<string, Repo>
  prGroupOf: SidebarPRGroupReader
  workspaceStatuses: readonly WorkspaceStatusDefinition[]
  placeholderRepoIds: ReadonlySet<string>
  importedWorktreesByRepo: ReadonlyMap<string, ImportedWorktreesCardCandidate>
  newExternalWorktreesInboxByRepo: ReadonlyMap<string, NewExternalWorktreesInboxCandidate>
  repoOrder?: Map<string, number>
  projectOrderBy: ProjectOrderBy
}

export function buildOrderedGroups(
  {
    groupBy,
    repoMap,
    prGroupOf,
    workspaceStatuses,
    placeholderRepoIds,
    importedWorktreesByRepo,
    newExternalWorktreesInboxByRepo,
    repoOrder,
    projectOrderBy
  }: SidebarGroupOrdering,
  {
    naturalWorktrees,
    projectIndex,
    displayRootByIdentity,
    pendingByRepo,
    folderWorkspaces = []
  }: {
    naturalWorktrees: readonly Worktree[]
    projectIndex: ProjectGroupingIndex | null
    displayRootByIdentity?: ReadonlyMap<string, Worktree>
    pendingByRepo: ReadonlyMap<string, PendingCreationRef[]>
    folderWorkspaces?: readonly RenderableFolderWorkspace[]
  }
): OrderedGroupEntry[] {
  if (groupBy === 'repo') {
    let noticeRepos: readonly (readonly [string, Repo])[] = EMPTY_NOTICE_REPOS
    if (importedWorktreesByRepo.size > 0 || newExternalWorktreesInboxByRepo.size > 0) {
      const pairs: (readonly [string, Repo])[] = []
      for (const [repoId, candidate] of importedWorktreesByRepo) {
        pairs.push([repoId, candidate.repo])
      }
      for (const [repoId, candidate] of newExternalWorktreesInboxByRepo) {
        pairs.push([repoId, candidate.repo])
      }
      noticeRepos = pairs
    }
    // Shared with paired-phone Project sections.
    return buildProjectSections({
      items: naturalWorktrees,
      repoIdOf: (worktree) => worktree.repoId,
      displayRepoIdOf: (worktree) =>
        (displayRootByIdentity?.get(getWorktreeHostIdentity(worktree)) ?? worktree).repoId,
      repoMap,
      projectIndex,
      placeholderRepoIds,
      noticeRepos,
      pendingRepoIds: pendingByRepo.keys(),
      repoOrder,
      projectOrderBy
    })
  }

  // Section emitters/clients supply status and PR labels.
  const grouped = new Map<string, WorktreeGroupEntry>()
  function laneFor(key: string): WorktreeGroupEntry {
    let group = grouped.get(key)
    if (!group) {
      group = { label: '', items: [], repo: undefined, repoIds: new Set() }
      grouped.set(key, group)
    }
    return group
  }

  for (const w of naturalWorktrees) {
    const key =
      groupBy === 'workspace-status'
        ? getWorkspaceStatusGroupKey(getWorkspaceStatus(w, workspaceStatuses))
        : getPRLaneKey(prGroupOf(w))
    const group = laneFor(key)
    group.items.push(w)
    group.repoIds.add(w.repoId)
  }
  // Folder workspaces bypass the worktree loop; create their lanes even when they are the only occupants (#15362).
  for (const pair of folderWorkspaces) {
    const group = laneFor(getFolderWorkspaceLaneKey(pair, groupBy, workspaceStatuses))
    group.folderWorkspaces ??= []
    group.folderWorkspaces.push(pair)
  }
  for (const group of grouped.values()) {
    group.folderWorkspaces?.sort((left, right) =>
      compareFolderWorkspacesForDisplay(left.folderWorkspace, right.folderWorkspace)
    )
  }
  const orderedGroups: OrderedGroupEntry[] = []
  function appendLane(key: string): void {
    const group = grouped.get(key)
    if (group) {
      orderedGroups.push([key, group])
    }
  }
  if (groupBy === 'pr-status') {
    for (const prGroup of PR_GROUP_ORDER) {
      appendLane(getPRLaneKey(prGroup))
    }
  } else if (groupBy === 'workspace-status') {
    // Status grouping is opt-in; omit empty sidebar lanes while the board keeps all drag targets.
    for (const status of workspaceStatuses) {
      appendLane(getWorkspaceStatusGroupKey(status.id))
    }
  } else {
    return orderProjectSections(grouped, repoMap, repoOrder, projectOrderBy)
  }
  return orderedGroups
}
