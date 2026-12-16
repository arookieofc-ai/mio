import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../shared/workspace-layout/layout-owner-switch'
import { getContextualTour } from '../../../../../shared/feature-education/contextual-tours/contextual-tours'
import { MAX_FEATURE_INTERACTION_BATCH } from '../../../../../shared/feature-education/interactions/feature-interactions'
import type { Tab, TabGroup } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { createReconciliationDrafts, finishReconciliationDrafts } from './tabs-reconciliation-batch'
import { ownsGlobalSelection } from '../../workspaces/selection/global-selection-owner'
import { isEditorTabContentType } from '../editor/tabs/editor-tab-content-type'
import { cachedUniqueEditorPlacementIndex } from '../editor/tabs/workspace-editor-files'
import { findGroupForTab, updateGroup } from './tab-group-state'
import { pickNextActiveTab, sanitizeRecentTabIds } from './tab-selection-history'
import type { TabsSliceGet, TabsSliceSet } from './tabs-slice-contract'
import { buildActiveSurfacePatch } from './tabs-surface'

function hasCompleteGroupOrder(group: TabGroup, tabs: readonly Tab[]): boolean {
  const missing = new Set(group.tabOrder)
  if (
    missing.size !== group.tabOrder.length ||
    (group.activeTabId !== null && !missing.has(group.activeTabId))
  ) {
    return false
  }
  for (const tab of tabs) {
    if (
      tab.groupId === group.id &&
      (tab.worktreeId !== group.worktreeId || !missing.delete(tab.id))
    ) {
      return false
    }
  }
  return missing.size === 0
}

function remainingEditorGroup(
  group: TabGroup,
  removed: ReadonlyMap<string, Tab>,
  tabs: Tab[],
  orderedIds: ReadonlySet<string>
): TabGroup {
  const order = orderedIds.size === group.tabOrder.length ? group.tabOrder : [...orderedIds]
  const tabOrder = order.filter((id) => !removed.has(id))
  const recentTabIds = sanitizeRecentTabIds(group.recentTabIds, tabOrder)
  let activeTabId = group.activeTabId
  if (activeTabId !== null && removed.has(activeTabId)) {
    const recent = new Set(group.recentTabIds)
    let lastActive = activeTabId
    for (const id of removed.keys()) {
      if (id === activeTabId || recent.has(id)) {
        lastActive = id
      }
    }
    activeTabId = pickNextActiveTab(
      order.filter((id) => id === lastActive || !removed.has(id)),
      recentTabIds,
      lastActive,
      tabs
    )
  }
  return { ...group, tabOrder, recentTabIds, activeTabId }
}

export function closeEditorBatch(
  set: TabsSliceSet,
  get: TabsSliceGet,
  tabs: readonly Tab[],
  scope: 'prefix' | 'selection'
): number {
  const lastTab = tabs.at(-1)
  if (MIO_LAYOUT_OWNER_IS_MAIN || !lastTab || tabs.length < 3) {
    return 0
  }
  const { worktreeId, groupId } = lastTab
  if (
    !tabs.every(
      (tab) =>
        tab.worktreeId === worktreeId &&
        tab.groupId === groupId &&
        isEditorTabContentType(tab.contentType)
    )
  ) {
    return 0
  }
  const state = get()
  const group = findGroupForTab(state.groupsByWorktree, worktreeId, groupId)
  if (!group || !state.closeUnifiedTab) {
    return 0
  }
  const removed = new Map<string, Tab>()
  const order = new Set(group.tabOrder)
  const placements = cachedUniqueEditorPlacementIndex(state.unifiedTabsByWorktree)
  for (const tab of tabs) {
    if (!order.has(tab.id)) {
      return 0
    }
    if (
      placements &&
      (placements.tabById.get(tab.id) !== tab ||
        placements.workspaceByTabId.get(tab.id) !== worktreeId)
    ) {
      return 0
    }
    removed.set(tab.id, tab)
  }
  if (removed.size !== tabs.length) {
    return 0
  }
  if (!placements) {
    let matches = 0
    for (const [workspaceId, rows] of Object.entries(state.unifiedTabsByWorktree)) {
      for (const row of rows) {
        const target = removed.get(row.id)
        if (!target) {
          continue
        }
        if (workspaceId !== worktreeId || target !== row) {
          return 0
        }
        matches++
      }
    }
    if (matches !== tabs.length) {
      return 0
    }
  }
  const currentTabs = state.unifiedTabsByWorktree[worktreeId]
  if (scope === 'prefix') {
    removed.delete(lastTab.id)
  } else if (order.size <= removed.size || !hasCompleteGroupOrder(group, currentTabs)) {
    return 0
  }
  const nextGroup = remainingEditorGroup(group, removed, currentTabs, order)
  if (
    group.activeTabId !== null &&
    removed.has(group.activeTabId) &&
    currentTabs.some((tab) => order.has(tab.id) && !isEditorTabContentType(tab.contentType)) &&
    !currentTabs.some(
      (tab) => tab.id === nextGroup.activeTabId && isEditorTabContentType(tab.contentType)
    )
  ) {
    return 0
  }
  const drafts = createReconciliationDrafts(state)
  drafts.unifiedTabs.set(
    worktreeId,
    currentTabs.filter((tab) => !removed.has(tab.id))
  )
  drafts.groups.set(worktreeId, updateGroup(state.groupsByWorktree[worktreeId], nextGroup))
  const layout = finishReconciliationDrafts(drafts, new Set(['unifiedTabs', 'groups']))
  set({
    ...layout,
    ...(ownsGlobalSelection(state, worktreeId)
      ? buildActiveSurfacePatch({ ...state, ...layout }, worktreeId)
      : {})
  })
  let remaining = removed.size
  while (remaining > 0) {
    const current = get()
    const step = current.activeContextualTourId
      ? getContextualTour(current.activeContextualTourId).steps[
          current.activeContextualTourStepIndex
        ]
      : undefined
    const count =
      step?.advanceOnFeatureInteraction === 'terminal-tabs'
        ? 1
        : Math.min(remaining, MAX_FEATURE_INTERACTION_BATCH)
    void current.recordFeatureInteraction?.('terminal-tabs', count)
    remaining -= count
  }
  return removed.size
}

export function closeRetiringTabs(
  set: TabsSliceSet,
  get: TabsSliceGet,
  tabs: readonly Tab[]
): void {
  const closed = closeEditorBatch(set, get, tabs, 'prefix')
  for (let index = closed; index < tabs.length; index++) {
    get().closeUnifiedTab?.(tabs[index].id, { editorRetirementHandled: true })
  }
}
