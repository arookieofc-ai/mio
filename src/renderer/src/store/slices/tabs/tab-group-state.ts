import type { Tab, TabGroup } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../shared/workspace-layout/layout-owner-switch'
import { workspaceRootGroupId } from '../../../../../shared/workspace-layout/persistence/workspace-layout-minted-ids'
import { replaceTabBuckets } from '../../record-transitions/keyed-record-transitions'
import { readRecordChanges } from '../../record-transitions/keyed-record-change-reads'
import {
  createTerminalTabOwnerIndex,
  type TerminalTabOwnerIndex
} from '../../terminals/ownership/terminal-tab-owner-index'
import { buildByIdIndex } from '../../../../../shared/collections/first-row-by-id-index'

type UnifiedTabLookup =
  | { source: Record<string, Tab[]>; worktreeId: string; byId?: ReadonlyMap<string, Tab> }
  | { source: Record<string, Tab[]>; owners: TerminalTabOwnerIndex }

let tabLookup: UnifiedTabLookup | undefined

export function findTabAndWorktree(
  tabsByWorktree: Record<string, Tab[]>,
  tabId: string
): { tab: Tab; worktreeId: string } | null {
  if (tabLookup?.source !== tabsByWorktree) {
    const previous = tabLookup && 'owners' in tabLookup ? tabLookup : undefined
    const changes = previous && readRecordChanges(tabsByWorktree, previous.source)
    if (changes?.kind !== 'addressed' || changes.added.length || changes.deleted.size) {
      const keys = Object.keys(tabsByWorktree)
      if (keys.length === 1) {
        const worktreeId = keys[0]
        tabLookup = { source: tabsByWorktree, worktreeId }
        const tab = tabsByWorktree[worktreeId].find((candidate) => candidate.id === tabId)
        return tab ? { tab, worktreeId } : null
      }
    }
    tabLookup = {
      source: tabsByWorktree,
      owners: previous?.owners ?? createTerminalTabOwnerIndex()
    }
  }
  if ('worktreeId' in tabLookup) {
    const { worktreeId } = tabLookup
    tabLookup.byId ??= buildByIdIndex(tabsByWorktree[worktreeId])
    const tab = tabLookup.byId.get(tabId)
    return tab ? { tab, worktreeId } : null
  }
  const location = tabLookup.owners.getFirstLocation(tabsByWorktree, tabId)
  return location && { tab: location.tab, worktreeId: location.worktreeId }
}

export function findGroupForTab(
  groupsByWorktree: Record<string, TabGroup[]>,
  worktreeId: string,
  groupId: string
): TabGroup | null {
  const groups = groupsByWorktree[worktreeId] ?? []
  return groups.find((g) => g.id === groupId) ?? null
}

export function findGroupAndWorktree(
  groupsByWorktree: Record<string, TabGroup[]>,
  groupId: string
): { group: TabGroup; worktreeId: string } | null {
  for (const [worktreeId, groups] of Object.entries(groupsByWorktree)) {
    const group = groups.find((candidate) => candidate.id === groupId)
    if (group) {
      return { group, worktreeId }
    }
  }
  return null
}

export function findTabByEntityInGroup(
  tabsByWorktree: Record<string, Tab[]>,
  worktreeId: string,
  groupId: string,
  entityId: string,
  contentType?: Tab['contentType']
): Tab | null {
  const tabs = tabsByWorktree[worktreeId] ?? []
  return (
    tabs.find(
      (tab) =>
        tab.groupId === groupId &&
        tab.entityId === entityId &&
        (contentType ? tab.contentType === contentType : true)
    ) ?? null
  )
}

/** ensureGroup for one worktree's groups; a created group becomes the worktree's only and active group. */
export function ensureWorktreeGroup(
  groups: TabGroup[] | undefined,
  worktreeId: string,
  preferredGroupId?: string
): { group: TabGroup; created: boolean } {
  const existing = groups?.find((group) => group.id === preferredGroupId) ?? groups?.[0]
  if (existing) {
    return { group: existing, created: false }
  }
  // Switch point: the root group id main and the Loader mint for a workspace with no group.
  const groupId = MIO_LAYOUT_OWNER_IS_MAIN ? workspaceRootGroupId(worktreeId) : createBrowserUuid()
  return { group: { id: groupId, worktreeId, activeTabId: null, tabOrder: [] }, created: true }
}

export function updateGroup(groups: TabGroup[], updated: TabGroup): TabGroup[] {
  return groups.map((g) => (g.id === updated.id ? updated : g))
}

/** Patch one tab; return null if absent so callers can return {} to Zustand. */
export function patchTab(
  tabsByWorktree: Record<string, Tab[]>,
  tabId: string,
  patch: Partial<Tab>
): { unifiedTabsByWorktree: Record<string, Tab[]> } | null {
  const found = findTabAndWorktree(tabsByWorktree, tabId)
  if (!found) {
    return null
  }
  const patchChangesTab = (Object.keys(patch) as (keyof Tab)[]).some(
    (key) => found.tab[key] !== patch[key]
  )
  if (!patchChangesTab) {
    return null
  }
  const { worktreeId } = found
  const tabs = tabsByWorktree[worktreeId] ?? []
  return {
    unifiedTabsByWorktree: replaceTabBuckets(tabsByWorktree, [
      [worktreeId, tabs.map((t) => (t.id === tabId ? { ...t, ...patch } : t))]
    ])
  }
}
