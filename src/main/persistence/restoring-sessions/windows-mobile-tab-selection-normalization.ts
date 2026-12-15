import type {
  PersistedMobileClientTabSelection,
  PersistedMobileClientTabSelections
} from '../../../shared/mio-profiles/persisted-state-types'
import type { WorkspaceSessionState } from '../../../shared/workspace-session/workspace-session-state-types'
import {
  resolveCanonicalLocalWindowsWorktreeId,
  type LocalWindowsKeyNormalizationOptions
} from './windows-worktree-key-normalization'

function mergeMobileClientSelection(
  kept: PersistedMobileClientTabSelection,
  moved: PersistedMobileClientTabSelection
): PersistedMobileClientTabSelection {
  const activeTabIdByGroupId: Record<string, string> = {
    ...moved.activeTabIdByGroupId,
    ...kept.activeTabIdByGroupId
  }
  const recentTabIds = [...(kept.recentTabIds ?? [])]
  for (const tabId of moved.recentTabIds ?? []) {
    if (!recentTabIds.includes(tabId)) {
      recentTabIds.push(tabId)
    }
  }
  return {
    activeTabId: kept.activeTabId ?? moved.activeTabId,
    activeGroupId: kept.activeGroupId ?? moved.activeGroupId,
    activeTabIdByGroupId,
    ...(recentTabIds.length > 0 ? { recentTabIds } : {})
  }
}

function remapSelectionGroups(
  selection: PersistedMobileClientTabSelection,
  remap: ReadonlyMap<string, string> | undefined,
  worktreeGroups: WorkspaceSessionState['tabGroups'] extends Record<string, infer G> | undefined
    ? G | undefined
    : never
): { selection: PersistedMobileClientTabSelection; changed: boolean } {
  let changed = false
  let activeGroupId = selection.activeGroupId
  if (activeGroupId && remap?.has(activeGroupId)) {
    activeGroupId = remap.get(activeGroupId)!
    changed = true
  }
  if (activeGroupId && worktreeGroups && worktreeGroups.length > 0) {
    const validGroupIds = new Set(worktreeGroups.map((group) => group.id))
    if (!validGroupIds.has(activeGroupId) && selection.activeTabId) {
      const owner = worktreeGroups.find((group) => group.tabOrder.includes(selection.activeTabId!))
      if (owner) {
        activeGroupId = owner.id
        changed = true
      }
    }
  }
  const activeTabIdByGroupId: Record<string, string> = {}
  for (const [groupId, tabId] of Object.entries(selection.activeTabIdByGroupId)) {
    const mappedGroupId = remap?.get(groupId) ?? groupId
    if (mappedGroupId !== groupId) {
      changed = true
    }
    if (!(mappedGroupId in activeTabIdByGroupId) || mappedGroupId === groupId) {
      activeTabIdByGroupId[mappedGroupId] = tabId
    }
  }
  if (!changed) {
    return { selection, changed: false }
  }
  return {
    changed: true,
    selection: {
      ...selection,
      activeGroupId,
      activeTabIdByGroupId
    }
  }
}

/** Re-key local Windows backslash `mobileClientTabSelectionsByDeviceId` entries and remap any
 *  `activeGroupId` / `activeTabIdByGroupId` references that pointed at a folded duplicate group. */
export function normalizeLocalWindowsMobileClientTabSelections(
  selections: PersistedMobileClientTabSelections,
  context: {
    workspaceSession: WorkspaceSessionState
    foldedGroupRemap: ReadonlyMap<string, ReadonlyMap<string, string>>
    canonicalByIdentity: ReadonlyMap<string, string>
    options?: LocalWindowsKeyNormalizationOptions
  }
): { selections: PersistedMobileClientTabSelections; changed: boolean } {
  let changed = false
  const next: PersistedMobileClientTabSelections = {}
  for (const [deviceId, byWorktree] of Object.entries(selections)) {
    const mergedByWorktree: Record<string, PersistedMobileClientTabSelection> = {}
    // Process canonical keys first so their choices win over legacy backslash aliases on collision.
    const entries = Object.entries(byWorktree).sort(([left], [right]) => {
      const leftBackslash = left.includes('\\') ? 1 : 0
      const rightBackslash = right.includes('\\') ? 1 : 0
      return leftBackslash - rightBackslash || left.localeCompare(right)
    })
    for (const [worktreeId, selection] of entries) {
      const canonicalId = resolveCanonicalLocalWindowsWorktreeId(
        worktreeId,
        context.options,
        context.canonicalByIdentity
      )
      if (canonicalId !== worktreeId) {
        changed = true
      }
      const remapped = remapSelectionGroups(
        selection,
        context.foldedGroupRemap.get(canonicalId),
        context.workspaceSession.tabGroups?.[canonicalId]
      )
      if (remapped.changed) {
        changed = true
      }
      const existing = mergedByWorktree[canonicalId]
      mergedByWorktree[canonicalId] = existing
        ? mergeMobileClientSelection(existing, remapped.selection)
        : remapped.selection
    }
    next[deviceId] = mergedByWorktree
  }
  return changed ? { selections: next, changed: true } : { selections, changed: false }
}
