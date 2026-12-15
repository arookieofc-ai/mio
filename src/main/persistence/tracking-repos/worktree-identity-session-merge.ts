import type { PersistedState } from '../../../shared/mio-profiles/persisted-state-types'
import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import type { TabGroupLayoutNode } from '../../../shared/workspace-layout/tab-groups/tab-types'
import { worktreeWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import {
  mergeSessionListRows,
  SESSION_MERGE_LIST_FIELDS,
  sessionListRowIds
} from './worktree-identity-session-list-merge'

// Worktree-keyed single values; the destination's stands only while it names a merged row.
const VALUE_FIELDS = [
  'activeFileIdByWorktree',
  'activeBrowserTabIdByWorktree',
  'activeTabTypeByWorktree',
  'activeTabIdByWorktree',
  'tabGroupLayouts',
  'activeGroupIdByWorktree',
  'defaultTerminalTabsAppliedByWorktreeId'
] as const satisfies readonly (keyof WorkspaceSessionState)[]

type Keyed = Record<string, unknown> | undefined

export type FoldedWorktreeSessionDestination = {
  session: WorkspaceSessionState
  foldedGroupRemap: Map<string, string>
}

/**
 * Fold the destination's rows under `newWorktreeId` into the source's under `oldWorktreeId`, so a
 * following migrateWorktreeIdentity moves one merged set instead of refusing on the collision.
 * The destination's rows come first; the source's follow unless the destination already has
 * them (a re-run adds nothing). Returns null when the session names no destination rows.
 */
export function foldWorktreeSessionDestination(
  session: WorkspaceSessionState,
  oldWorktreeId: string,
  newWorktreeId: string
): WorkspaceSessionState | null {
  return (
    foldWorktreeSessionDestinationWithGroupRemap(session, oldWorktreeId, newWorktreeId)?.session ??
    null
  )
}

export function foldWorktreeSessionDestinationWithGroupRemap(
  session: WorkspaceSessionState,
  oldWorktreeId: string,
  newWorktreeId: string
): FoldedWorktreeSessionDestination | null {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the worktree-keyed record fields listed above are read, each a Record<string, unknown> or undefined.
  const view = session as unknown as Readonly<Record<string, Keyed>>
  const touched = [...SESSION_MERGE_LIST_FIELDS, ...VALUE_FIELDS].filter(
    (field) => view[field] && newWorktreeId in (view[field] ?? {})
  )
  if (touched.length === 0) {
    return null
  }
  const next: Record<string, unknown> = { ...session }
  const mergedLists: Record<string, unknown> = {}
  const droppedUnifiedTabIds = new Set<string>()
  for (const field of SESSION_MERGE_LIST_FIELDS) {
    const record = view[field]
    if (!record || !(newWorktreeId in record)) {
      mergedLists[field] = record?.[oldWorktreeId]
      continue
    }
    const kept: unknown[] = Array.isArray(record[newWorktreeId]) ? record[newWorktreeId] : []
    const moved: unknown[] = Array.isArray(record[oldWorktreeId]) ? record[oldWorktreeId] : []
    const merged = mergeSessionListRows(field, kept, moved, droppedUnifiedTabIds)
    mergedLists[field] = merged
    const { [newWorktreeId]: _dropped, ...rest } = record
    next[field] = { ...rest, [oldWorktreeId]: merged }
  }
  // The destination's active tab, layout and choices stand while its active tab is a merged row,
  // or when it owns a persisted layout and group set; otherwise the source's stand.
  const activeTab = view.activeTabIdByWorktree?.[newWorktreeId]
  const destinationGroups = view.tabGroups?.[newWorktreeId]
  const hasDestinationGroups = Array.isArray(destinationGroups) && destinationGroups.length > 0
  const keepDestination =
    (typeof activeTab === 'string' &&
      SESSION_MERGE_LIST_FIELDS.some((field) =>
        sessionListRowIds(field, mergedLists[field]).has(activeTab)
      )) ||
    (hasDestinationGroups && view.tabGroupLayouts?.[newWorktreeId] !== undefined)
  for (const field of VALUE_FIELDS) {
    const record = view[field]
    if (!record || !(newWorktreeId in record)) {
      continue
    }
    const { [newWorktreeId]: kept, ...rest } = record
    const value = keepDestination || !(oldWorktreeId in record) ? kept : record[oldWorktreeId]
    next[field] = { ...rest, [oldWorktreeId]: value }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a shallow copy of a session with only worktree-keyed record fields re-keyed.
  return withReachableTabGroups(
    next as unknown as WorkspaceSessionState,
    oldWorktreeId,
    droppedUnifiedTabIds
  )
}

function layoutGroupIds(
  node: TabGroupLayoutNode | undefined,
  into = new Set<string>()
): Set<string> {
  if (node?.type === 'leaf') {
    into.add(node.groupId)
  } else if (node) {
    layoutGroupIds(node.first, into)
    layoutGroupIds(node.second, into)
  }
  return into
}

/** One side's layout was kept, so the other side's groups are in no leaf and would never render:
 *  fold their tabs into the kept layout's active (or first) group, as one group of the window. */
function withReachableTabGroups(
  session: WorkspaceSessionState,
  worktreeId: string,
  droppedUnifiedTabIds: ReadonlySet<string>
): FoldedWorktreeSessionDestination {
  const foldedGroupRemap = new Map<string, string>()
  const groups = session.tabGroups?.[worktreeId]
  const inLayout = layoutGroupIds(session.tabGroupLayouts?.[worktreeId])
  const orphans = (groups ?? []).filter((group) => !inLayout.has(group.id))
  const activeGroupId = session.activeGroupIdByWorktree?.[worktreeId]
  const target =
    groups?.find((group) => group.id === activeGroupId && inLayout.has(group.id)) ??
    groups?.find((group) => inLayout.has(group.id))
  if (!groups || !target || orphans.length === 0) {
    return { session, foldedGroupRemap }
  }
  const orphanIds = new Set(orphans.map((group) => group.id))
  for (const orphanId of orphanIds) {
    foldedGroupRemap.set(orphanId, target.id)
  }
  const tabOrder = target.tabOrder.filter((tabId) => !droppedUnifiedTabIds.has(tabId))
  for (const tabId of orphans.flatMap((group) => group.tabOrder)) {
    if (!droppedUnifiedTabIds.has(tabId) && !tabOrder.includes(tabId)) {
      tabOrder.push(tabId)
    }
  }
  const recentTabIds = (target.recentTabIds ?? []).filter(
    (tabId) => !droppedUnifiedTabIds.has(tabId)
  )
  for (const tabId of orphans.flatMap((group) => group.recentTabIds ?? [])) {
    if (!droppedUnifiedTabIds.has(tabId) && !recentTabIds.includes(tabId)) {
      recentTabIds.push(tabId)
    }
  }
  const nextGroups = groups
    .filter((group) => !orphanIds.has(group.id))
    .map((group) =>
      group.id === target.id
        ? { ...group, tabOrder, ...(recentTabIds.length > 0 ? { recentTabIds } : {}) }
        : group
    )
  const tabs = session.unifiedTabs?.[worktreeId]
  return {
    foldedGroupRemap,
    session: {
      ...session,
      tabGroups: { ...session.tabGroups, [worktreeId]: nextGroups },
      // The layout and the active group can come from different sides; never name a folded group.
      ...(activeGroupId !== undefined && orphanIds.has(activeGroupId)
        ? {
            activeGroupIdByWorktree: {
              ...session.activeGroupIdByWorktree,
              [worktreeId]: target.id
            }
          }
        : {}),
      ...(tabs
        ? {
            unifiedTabs: {
              ...session.unifiedTabs,
              [worktreeId]: tabs.map((tab) =>
                orphanIds.has(tab.groupId) ? { ...tab, groupId: target.id } : tab
              )
            }
          }
        : {})
    }
  }
}

/**
 * Before migrateWorktreeIdentity(old → new, { mergeDestination }) runs: lineage and UI rows the
 * destination already holds stay its own, so the move does not carry the source's over them.
 */
export function keepDestinationLineage(
  state: PersistedState,
  oldWorktreeId: string,
  newWorktreeId: string
): void {
  const oldWorkspaceKey = worktreeWorkspaceKey(oldWorktreeId)
  const newWorkspaceKey = worktreeWorkspaceKey(newWorktreeId)
  const ui = state.ui
  const uiRecords: (Record<string, unknown> | undefined)[] = [
    ui?.explorerDisplayRootByWorktree,
    ui?.gitGraphFiltersByWorktree,
    ui?.showDotfilesByWorktree,
    ui?.notificationsMutedByWorktree,
    ...Object.values(state.mobileClientTabSelectionsByDeviceId ?? {})
  ]
  if (newWorktreeId in state.worktreeLineageById) {
    delete state.worktreeLineageById[oldWorktreeId]
  }
  if (newWorkspaceKey in state.workspaceLineageByChildKey) {
    delete state.workspaceLineageByChildKey[oldWorkspaceKey]
  }
  if (state.crossStoreLineageByChildKey && newWorkspaceKey in state.crossStoreLineageByChildKey) {
    delete state.crossStoreLineageByChildKey[oldWorkspaceKey]
  }
  for (const record of uiRecords) {
    if (record && newWorktreeId in record) {
      delete record[oldWorktreeId]
    }
  }
}
