import { shallow } from 'zustand/shallow'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { HiddenProjects } from '../../../../../../shared/project/catalog/hidden-projects'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import type { WorktreeLineage } from '../../../../../../shared/worktree/lineage-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type {
  ExecutionHostId,
  ExecutionHostScope
} from '../../../../../../shared/execution-host/execution-host'
import {
  getIndexedAllWorktrees,
  getSingleWorktreeReplacementIndex
} from '@/store/slices/worktrees/listing/worktree-catalog-index'
import {
  selectVisibleSidebarWorktrees,
  withoutBotListedWorktrees
} from '../../../../../../shared/sidebar-list/selection/visible-worktrees'
import type { SidebarLineageParentIdentities } from '../../../../../../shared/sidebar-list/lineage/worktree-lineage-projection'
import { hasAnyLineageSource } from '../../../../../../shared/sidebar-list/lineage/pinned-section-worktrees'
import { buildDesktopWorkspaceRowFactReader } from './desktop-workspace-row-facts'
import { sidebarWorkspaceRowFilters } from '../controls/sidebar-filter-actions'
import {
  getLineageAncestorIndex,
  getSortedWorktreeRankIndex,
  getSortedWorktrees
} from './visible-worktree-indexes'

// Separate store binding avoids attention-slice import cycles; shared builders retain the filter rules.

export type VisibleWorktreeOptions = {
  filterRepoIds: readonly string[]
  showSleepingWorkspaces: boolean
  tabsByWorktree: Record<string, Pick<TerminalTab, 'id'>[]> | null
  ptyIdsByTabId: Record<string, string[]> | null
  browserTabsByWorktree?: Record<string, { id: string }[]> | null
  worktreeIdsWithLiveAgent: ReadonlySet<string>
  worktreeIdsWithStructuredChat?: ReadonlySet<string>
  hideDefaultBranchWorkspace: boolean
  hideAutomationGeneratedWorkspaces: boolean
  hideCliCreatedWorkspaces: boolean
  hideDetachedHeadWorkspaces: boolean
  hideWorkspacesFromOtherDevices: boolean
  pairedDeviceIdsByEnvironment: ReadonlyMap<string, string>
  alwaysShowDefaultBranchWorkspace?: boolean
  repoMap: Map<string, Repo>
  hiddenProjects: HiddenProjects
  workspaceHostScope: ExecutionHostScope
  visibleWorkspaceHostIds?: readonly ExecutionHostId[] | null
  defaultHostId: ExecutionHostId
  worktreeLineageById: Record<string, WorktreeLineage>
  /** selectSidebarLineageParentIdentities: present only while a store holds a cross-store parent. */
  lineageParentIdentities?: SidebarLineageParentIdentities
  injectLineageAncestors?: boolean
  preserveLineageParentOrder?: boolean
  forcedVisibleWorktreeIds?: readonly string[]
  /** The sorted keys are host identities (the stamp sort's), not bare ids, so a same-id pair keeps two ranks. */
  sortedByHostIdentity?: boolean
  /** Exempt from the sleeping sweep only; unlike forcedVisibleWorktreeIds, every other filter still applies. */
  sleepingSweepExemptWorktreeIds?: ReadonlySet<string>
  /** Host identities listed under their bot instead of their project; not a filter, so muting and filter counts ignore it. */
  botListedWorktreeIdentities?: ReadonlySet<string>
}

const NO_ANCESTORS = {
  ancestorByIdentity: new Map<string, Worktree>(),
  lineageCandidateIds: undefined
}
type ActivityChanges = ReadonlyMap<Worktree, Worktree>
const visibleActivity = new WeakMap<
  readonly Worktree[],
  WeakMap<readonly Worktree[], ActivityChanges>
>()

export function hasVisibleActivityChange(
  previous: readonly Worktree[],
  current: readonly Worktree[]
) {
  return visibleActivity.get(current)?.has(previous) ?? false
}

export function computeVisibleWorktrees(
  worktreesByRepo: Record<string, Worktree[]>,
  sortedKeys: readonly string[],
  opts: VisibleWorktreeOptions
): Worktree[] {
  const rows = getIndexedAllWorktrees(worktreesByRepo)
  const injectLineageAncestors =
    opts.injectLineageAncestors !== false &&
    hasAnyLineageSource(rows, opts.worktreeLineageById, opts.lineageParentIdentities)
  const ordered =
    opts.sortedByHostIdentity &&
    !opts.forcedVisibleWorktreeIds?.length &&
    !(injectLineageAncestors && opts.preserveLineageParentOrder)
      ? getSortedWorktrees(rows, sortedKeys)
      : undefined
  const rankByKey = ordered ? undefined : getSortedWorktreeRankIndex(sortedKeys)
  const keyOf = opts.sortedByHostIdentity
    ? getWorktreeHostIdentity
    : (worktree: Worktree) => worktree.id
  const ancestors = opts.forcedVisibleWorktreeIds?.length
    ? getLineageAncestorIndex(worktreesByRepo)
    : injectLineageAncestors
      ? getLineageAncestorIndex(
          worktreesByRepo,
          opts.worktreeLineageById,
          opts.lineageParentIdentities
        )
      : NO_ANCESTORS
  return selectVisibleSidebarWorktrees({
    rows: withoutBotListedWorktrees(ordered ?? rows, opts.botListedWorktreeIdentities),
    ancestorByIdentity: ancestors.ancestorByIdentity,
    lineageCandidateIds: ancestors.lineageCandidateIds,
    rankOf: rankByKey ? (worktree) => rankByKey.get(keyOf(worktree)) : null,
    filters: sidebarWorkspaceRowFilters(opts),
    facts: buildDesktopWorkspaceRowFactReader(opts),
    worktreeLineageById: opts.worktreeLineageById,
    lineageParentIdentities: opts.lineageParentIdentities,
    filterRepoIds: opts.filterRepoIds,
    injectLineageAncestors,
    preserveLineageParentOrder: opts.preserveLineageParentOrder,
    forcedVisibleWorktreeIds: opts.forcedVisibleWorktreeIds
  })
}

export function getActivityReplacements(
  previous: readonly Worktree[],
  current: readonly Worktree[]
): ActivityChanges | undefined {
  if (previous.length !== current.length) {
    return undefined
  }
  const visibleChanges = visibleActivity.get(current)?.get(previous)
  if (visibleChanges) {
    return visibleChanges
  }
  const replacements = new Map<Worktree, Worktree>()
  if (previous === current) {
    return replacements
  }
  const single = getSingleWorktreeReplacementIndex(previous, current)
  const end = single === undefined ? current.length : single + 1
  for (let index = single ?? 0; index < end; index++) {
    const before = previous[index]
    const after = current[index]
    if (before === after) {
      continue
    }
    if (
      before.id !== after.id ||
      !shallow({ ...before, lastActivityAt: after.lastActivityAt, isUnread: after.isUnread }, after)
    ) {
      return undefined
    }
    replacements.set(before, after)
  }
  return replacements
}

export function createActivityRowReplacer(replacements: ActivityChanges) {
  const single = replacements.size === 1 ? replacements.entries().next().value : undefined
  function replace(rows: Worktree[]): Worktree[]
  function replace(rows: readonly Worktree[]): readonly Worktree[]
  function replace(rows: readonly Worktree[]): readonly Worktree[] {
    if (!replacements.size) {
      return rows
    }
    if (single) {
      const index = rows.indexOf(single[0])
      if (index === -1) {
        return rows
      }
      const next = rows.slice()
      next[index] = single[1]
      return next
    }
    let next: Worktree[] | undefined
    for (let index = 0; index < rows.length; index++) {
      const replacement = replacements.get(rows[index])
      if (replacement) {
        next ??= rows.slice()
        next[index] = replacement
      }
    }
    return next ?? rows
  }
  return replace
}

export function createVisibleWorktreeSelector(
  sortedKeys: readonly string[],
  opts: VisibleWorktreeOptions
) {
  let previous: { rows: Worktree[]; visible: Worktree[] } | undefined
  return (worktreesByRepo: Record<string, Worktree[]>): Worktree[] => {
    const rows = getIndexedAllWorktrees(worktreesByRepo)
    const replacements = previous && getActivityReplacements(previous.rows, rows)
    let visible: Worktree[]
    if (previous && replacements) {
      visible = createActivityRowReplacer(replacements)(previous.visible)
      if (visible !== previous.visible && replacements.size === 1) {
        visibleActivity.set(visible, new WeakMap([[previous.visible, replacements]]))
      }
    } else {
      visible = computeVisibleWorktrees(worktreesByRepo, sortedKeys, opts)
    }
    previous = { rows, visible }
    return visible
  }
}

export function computeVisibleWorktreeIds(
  worktreesByRepo: Record<string, Worktree[]>,
  sortedKeys: readonly string[],
  opts: VisibleWorktreeOptions
): string[] {
  return computeVisibleWorktrees(worktreesByRepo, sortedKeys, opts).map((worktree) => worktree.id)
}
