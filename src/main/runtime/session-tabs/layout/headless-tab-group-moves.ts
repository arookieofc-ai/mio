import { normalizeMobileSessionTabSelection } from './mobile-session-tab-selection'
import { RuntimeHeadlessTabProperties } from './headless-tab-properties'
import type {
  RuntimeMobileSessionTabGroup,
  RuntimeMobileSessionTabMove,
  RuntimeMobileSessionTabMoveResult,
  RuntimeMobileSessionTabsSnapshot
} from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  buildHeadlessTabGroupMove,
  buildHeadlessTabGroupSplit
} from '../../../../shared/workspace-layout/tab-groups/tab-group-moves'
import { randomUUID } from 'node:crypto'
import { withSelectedTabs } from './headless-tab-group-selection'
import type { TabGroupLayoutNode } from '../../../../shared/workspace-layout/tab-groups/tab-types'

export abstract class RuntimeHeadlessTabGroups extends RuntimeHeadlessTabProperties {
  protected moveHeadlessMobileSessionTab(
    worktreeId: string,
    snapshot: RuntimeMobileSessionTabsSnapshot,
    move: RuntimeMobileSessionTabMove
  ): RuntimeMobileSessionTabMoveResult {
    if (move.kind !== 'reorder' && move.kind !== 'split' && move.kind !== 'move-to-group') {
      throw new Error('renderer_unavailable')
    }
    const hostTabId = this.resolveMobileSessionHostTabId(snapshot, move.tabId)
    if (!hostTabId) {
      throw new Error('tab_not_found')
    }
    const targetGroup = this.requireHeadlessTargetGroup(snapshot, move.targetGroupId)
    const existingGroups = snapshot.tabGroups ?? []
    if (move.kind !== 'reorder') {
      const layoutInput = {
        groups: existingGroups,
        layout: snapshot.tabGroupLayout,
        tabId: hostTabId,
        targetGroupId: move.targetGroupId
      }
      const activeGroupId = move.kind === 'split' ? randomUUID() : move.targetGroupId
      const changed =
        move.kind === 'split'
          ? buildHeadlessTabGroupSplit({
              ...layoutInput,
              splitDirection: move.splitDirection,
              newGroupId: activeGroupId
            })
          : buildHeadlessTabGroupMove({ ...layoutInput, index: move.index })
      if (!changed) {
        // Mirror renderer no-op drops without churning the snapshot.
        return { moved: true }
      }
      // Selection follows the destination so Home placement on store cannot reclaim focus.
      return this.publishHeadlessTabMove(worktreeId, snapshot, {
        activeGroupId,
        tabGroups: withSelectedTabs(existingGroups, changed.groups, hostTabId),
        tabGroupLayout: changed.layout ?? { type: 'leaf', groupId: move.targetGroupId }
      })
    }
    const tabOrder = this.normalizeMobileSessionTabOrder(snapshot, targetGroup, move.tabOrder)
    const orderIndexByParentTabId = new Map(tabOrder.map((tabId, index) => [tabId, index]))
    const nextTabs = [...snapshot.tabs].sort((a, b) => {
      const aParent = a.type === 'terminal' ? a.parentTabId : a.id
      const bParent = b.type === 'terminal' ? b.parentTabId : b.id
      const aIndex = orderIndexByParentTabId.get(aParent) ?? Number.MAX_SAFE_INTEGER
      const bIndex = orderIndexByParentTabId.get(bParent) ?? Number.MAX_SAFE_INTEGER
      return aIndex - bIndex
    })
    // Reorder only the addressed group or multi-group siblings disappear.
    const nextGroups = existingGroups.some((group) => group.id === targetGroup.id)
      ? existingGroups.map((group) =>
          group.id === targetGroup.id ? { ...group, tabOrder } : group
        )
      : [{ ...targetGroup, tabOrder }]
    return this.publishHeadlessTabMove(worktreeId, snapshot, {
      tabGroups: nextGroups,
      tabs: nextTabs
    })
  }

  private publishHeadlessTabMove(
    worktreeId: string,
    snapshot: RuntimeMobileSessionTabsSnapshot,
    change: { tabGroups: RuntimeMobileSessionTabGroup[] } & Partial<
      Pick<RuntimeMobileSessionTabsSnapshot, 'activeGroupId' | 'tabs' | 'tabGroupLayout'>
    >
  ): RuntimeMobileSessionTabMoveResult {
    const nextSnapshot = normalizeMobileSessionTabSelection({
      ...snapshot,
      publicationEpoch: `headless:${Date.now().toString(36)}`,
      snapshotVersion: snapshot.snapshotVersion + 1,
      ...change
    })
    this.persistHeadlessTabGroups(worktreeId, change.tabGroups, nextSnapshot.tabGroupLayout)
    // Storing can place a bot's Home; publish what was stored.
    this.emitMobileSessionTabsSnapshot(this.storeMobileSessionSnapshot(worktreeId, nextSnapshot))
    return { moved: true }
  }

  // Builders return null for missing targets and legitimate no-ops; only no-ops succeed.
  protected requireHeadlessTargetGroup(
    snapshot: RuntimeMobileSessionTabsSnapshot,
    targetGroupId: string
  ): RuntimeMobileSessionTabGroup {
    const targetGroup = this.toMobileSessionTabsResult(snapshot).tabGroups?.find(
      (group) => group.id === targetGroupId
    )
    if (!targetGroup) {
      throw new Error('target_group_not_found')
    }
    return targetGroup
  }

  // Persist headless groups across rebuilds; obsolete when group moves become layout commands.
  protected persistHeadlessTabGroups(
    worktreeId: string,
    groups: readonly RuntimeMobileSessionTabGroup[],
    layout: TabGroupLayoutNode | null | undefined
  ): void {
    const session = this.getWorkspaceSessionForWorktree(worktreeId)
    if (!session || !this.store?.setWorkspaceSession) {
      return
    }
    const groupIdByTabId = new Map(
      groups.flatMap((group) => group.tabOrder.map((tabId) => [tabId, group.id] as const))
    )
    const entries = session.unifiedTabs?.[worktreeId]
    // The Store orders the rows by these groups on write.
    this.setWorkspaceSessionForWorktree(worktreeId, {
      ...session,
      ...(entries
        ? {
            unifiedTabs: {
              ...session.unifiedTabs,
              [worktreeId]: entries.map((entry) => ({
                ...entry,
                groupId: groupIdByTabId.get(entry.id) ?? entry.groupId
              }))
            }
          }
        : {}),
      tabGroups: {
        ...session.tabGroups,
        [worktreeId]: groups.map((group) => ({
          id: group.id,
          worktreeId,
          activeTabId: group.activeTabId,
          tabOrder: [...group.tabOrder],
          ...(group.recentTabIds ? { recentTabIds: [...group.recentTabIds] } : {})
        }))
      },
      ...(layout ? { tabGroupLayouts: { ...session.tabGroupLayouts, [worktreeId]: layout } } : {})
    })
  }
}
