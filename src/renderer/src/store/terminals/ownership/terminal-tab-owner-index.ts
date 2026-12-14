import { readTabMapChanges } from '@/store/record-transitions/keyed-record-change-reads'

import {
  type TerminalTabOwnerBuckets,
  type IndexedTerminalTabBucket,
  indexTerminalTabBucket,
  firstTerminalTabPosition,
  compareTerminalTabBucketOrder
} from './terminal-tab-bucket-index'

const noOwners: ReadonlySet<string> = new Set()

function diffUnknownTabOwnerKeys(tabsByWorktree: TerminalTabOwnerBuckets): string[] {
  return Object.keys(tabsByWorktree)
}

export type TerminalTabOwnerIndex = {
  getOwners(tabsByWorktree: TerminalTabOwnerBuckets): ReadonlyMap<string, string>
  getOwner(tabsByWorktree: TerminalTabOwnerBuckets, tabId: string): string | null
  getFirstOwner(tabsByWorktree: TerminalTabOwnerBuckets, tabId: string): string | null
  getFirstLocation<T extends { id: string }>(
    tabsByWorktree: TerminalTabOwnerBuckets<T>,
    tabId: string
  ): { worktreeId: string; index: number; tab: T } | null
  getFirstTab<T extends { id: string }>(
    tabsByWorktree: TerminalTabOwnerBuckets<T>,
    tabId: string
  ): T | undefined
  getTab<T extends { id: string }>(
    tabsByWorktree: TerminalTabOwnerBuckets<T>,
    tabId: string
  ): T | undefined
  hasOwnerOutside(
    tabsByWorktree: TerminalTabOwnerBuckets,
    tabId: string,
    expectedWorkspaceId: string
  ): boolean
  getOwnerIds(tabsByWorktree: TerminalTabOwnerBuckets, tabId: string): ReadonlySet<string>
  adoptMetadataOnlyBucketReplacements(
    previousTabsByWorktree: TerminalTabOwnerBuckets,
    nextTabsByWorktree: TerminalTabOwnerBuckets,
    replacedWorktreeIds: Iterable<string>
  ): void
}

export function createTerminalTabOwnerIndex(): TerminalTabOwnerIndex {
  let source: TerminalTabOwnerBuckets | null = null
  const bucketOrder = new Map<string, number>()
  let nextBucketOrder = 0
  const bucketByWorktreeId = new Map<string, IndexedTerminalTabBucket>()
  const worktreeIdsByTabId = new Map<string, Set<string>>()
  const ownerByTabId = new Map<string, string>()
  const firstOwnerByTabId = new Map<string, string>()
  const duplicateTabIds = new Set<string>()

  const replaceBucket = (
    worktreeId: string,
    tabs: IndexedTerminalTabBucket['source'] | undefined,
    affected: Set<string>
  ): void => {
    const previous = bucketByWorktreeId.get(worktreeId)
    if (previous?.source === tabs) {
      return
    }
    if (
      previous &&
      tabs &&
      previous.source.length === tabs.length &&
      tabs.every((tab, index) => tab.id === previous.source[index].id)
    ) {
      previous.source = tabs
      return
    }
    const next = tabs && indexTerminalTabBucket(tabs)
    for (const tabId of previous?.tabIds ?? []) {
      if (next?.tabIds.has(tabId)) {
        continue
      }
      affected.add(tabId)
      const worktreeIds = worktreeIdsByTabId.get(tabId)
      if (!worktreeIds) {
        continue
      }
      worktreeIds.delete(worktreeId)
      if (worktreeIds.size < 2) {
        duplicateTabIds.delete(tabId)
      }
      if (worktreeIds.size === 0) {
        worktreeIdsByTabId.delete(tabId)
      }
    }
    if (!next) {
      bucketByWorktreeId.delete(worktreeId)
      return
    }
    bucketByWorktreeId.set(worktreeId, next)
    for (const tabId of next.tabIds) {
      if (previous?.tabIds.has(tabId)) {
        continue
      }
      affected.add(tabId)
      const worktreeIds = worktreeIdsByTabId.get(tabId)
      if (worktreeIds) {
        worktreeIds.add(worktreeId)
        if (worktreeIds.size > 1) {
          duplicateTabIds.add(tabId)
        }
      } else {
        worktreeIdsByTabId.set(tabId, new Set([worktreeId]))
      }
    }
  }

  const resolveOwners = (tabId: string): void => {
    let owner: string | undefined
    let first: string | undefined
    for (const id of worktreeIdsByTabId.get(tabId) ?? []) {
      if (owner === undefined || compareTerminalTabBucketOrder(bucketOrder, id, owner) > 0) {
        owner = id
      }
      if (first === undefined || compareTerminalTabBucketOrder(bucketOrder, id, first) < 0) {
        first = id
      }
    }
    if (owner === undefined) {
      ownerByTabId.delete(tabId)
      firstOwnerByTabId.delete(tabId)
    } else {
      ownerByTabId.set(tabId, owner)
      firstOwnerByTabId.set(tabId, first!)
    }
  }

  const update = (tabsByWorktree: TerminalTabOwnerBuckets): ReadonlyMap<string, string> => {
    if (source === tabsByWorktree) {
      return ownerByTabId
    }

    const changes = source ? readTabMapChanges(tabsByWorktree, source) : null
    if (changes?.kind === 'addressed' && source) {
      const affectedTabIds = new Set<string>()
      for (const worktreeId of changes.addedWorkspaceIds) {
        bucketOrder.set(worktreeId, nextBucketOrder++)
      }
      for (const worktreeId of changes.workspaceIds) {
        const tabs = Object.hasOwn(tabsByWorktree, worktreeId)
          ? tabsByWorktree[worktreeId]
          : undefined
        replaceBucket(worktreeId, tabs, affectedTabIds)
        if (!tabs) {
          bucketOrder.delete(worktreeId)
        }
      }
      for (const tabId of affectedTabIds) {
        resolveOwners(tabId)
      }
      source = tabsByWorktree
      return ownerByTabId
    }

    // Unknown patches need a bucket identity diff; only reordered duplicate owners need revisiting.
    const nextOrderedKeys = diffUnknownTabOwnerKeys(tabsByWorktree)
    const nextKeySet = new Set(nextOrderedKeys)
    const affectedTabIds = new Set<string>()

    for (const worktreeId of bucketByWorktreeId.keys()) {
      if (!nextKeySet.has(worktreeId)) {
        replaceBucket(worktreeId, undefined, affectedTabIds)
      }
    }

    for (const worktreeId of nextOrderedKeys) {
      replaceBucket(worktreeId, tabsByWorktree[worktreeId] ?? [], affectedTabIds)
    }

    const previousOrderedKeys = source ? diffUnknownTabOwnerKeys(source) : [...bucketOrder.keys()]
    const orderChanged =
      nextOrderedKeys.length !== previousOrderedKeys.length ||
      nextOrderedKeys.some((id, index) => id !== previousOrderedKeys[index])
    if (orderChanged) {
      bucketOrder.clear()
      for (const [order, id] of nextOrderedKeys.entries()) {
        bucketOrder.set(id, order)
      }
      nextBucketOrder = nextOrderedKeys.length
      const survivingKeys = previousOrderedKeys.filter((id) => nextKeySet.has(id))
      const existingKeys = nextOrderedKeys.filter((id) => source && Object.hasOwn(source, id))
      if (existingKeys.some((id, index) => id !== survivingKeys[index])) {
        for (const tabId of duplicateTabIds) {
          affectedTabIds.add(tabId)
        }
      }
    }
    for (const tabId of affectedTabIds) {
      resolveOwners(tabId)
    }

    source = tabsByWorktree
    return ownerByTabId
  }

  const adoptMetadataOnlyBucketReplacements = (
    previousTabsByWorktree: TerminalTabOwnerBuckets,
    nextTabsByWorktree: TerminalTabOwnerBuckets,
    replacedWorktreeIds: Iterable<string>
  ): void => {
    if (source !== previousTabsByWorktree) {
      return
    }
    for (const worktreeId of replacedWorktreeIds) {
      const indexed = bucketByWorktreeId.get(worktreeId)
      const previousTabs = previousTabsByWorktree[worktreeId]
      const nextTabs = nextTabsByWorktree[worktreeId]
      if (!indexed || indexed.source !== previousTabs || !nextTabs) {
        // Only title-only replacements preserve topology; unexpected callers must fall back to the normal diff.
        source = null
        return
      }
      indexed.source = nextTabs
    }
    // Titles preserve IDs/key order; adopt the produced map so the next owner lookup stays O(1).
    source = nextTabsByWorktree
  }

  function tabForOwner<T extends { id: string }>(
    tabs: TerminalTabOwnerBuckets<T>,
    tabId: string,
    owner: string | undefined
  ): T | undefined {
    if (owner === undefined) {
      return undefined
    }
    const index = firstTerminalTabPosition(bucketByWorktreeId.get(owner), tabId)
    return index === undefined ? undefined : tabs[owner][index]
  }

  return {
    getOwners: update,
    getOwner: (tabsByWorktree, tabId) => update(tabsByWorktree).get(tabId) ?? null,
    getOwnerIds: (tabsByWorktree, tabId) => {
      update(tabsByWorktree)
      return worktreeIdsByTabId.get(tabId) ?? noOwners
    },
    getFirstOwner: (tabsByWorktree, tabId) => {
      update(tabsByWorktree)
      return firstOwnerByTabId.get(tabId) ?? null
    },
    getFirstLocation: (tabsByWorktree, tabId) => {
      update(tabsByWorktree)
      const worktreeId = firstOwnerByTabId.get(tabId)
      if (worktreeId === undefined) {
        return null
      }
      const index = firstTerminalTabPosition(bucketByWorktreeId.get(worktreeId), tabId)
      return index === undefined
        ? null
        : { worktreeId, index, tab: tabsByWorktree[worktreeId][index] }
    },
    getFirstTab: (tabsByWorktree, tabId) => {
      update(tabsByWorktree)
      return tabForOwner(tabsByWorktree, tabId, firstOwnerByTabId.get(tabId))
    },
    getTab: (tabsByWorktree, tabId) => {
      const owner = update(tabsByWorktree).get(tabId)
      return tabForOwner(tabsByWorktree, tabId, owner)
    },
    hasOwnerOutside: (tabsByWorktree, tabId, expectedWorkspaceId) => {
      update(tabsByWorktree)
      const owners = worktreeIdsByTabId.get(tabId)
      return owners !== undefined && (owners.size > 1 || !owners.has(expectedWorkspaceId))
    },
    adoptMetadataOnlyBucketReplacements
  }
}

const sharedTerminalTabOwnerIndex = createTerminalTabOwnerIndex()

export const getTerminalTabOwnerWorktreeIds = sharedTerminalTabOwnerIndex.getOwnerIds
export const getFirstTerminalTabOwnerWorktreeId = sharedTerminalTabOwnerIndex.getFirstOwner
export const getFirstTerminalTab = sharedTerminalTabOwnerIndex.getFirstTab
export const getFirstTerminalTabLocation = sharedTerminalTabOwnerIndex.getFirstLocation

export const terminalTabHasOwnerOutside = sharedTerminalTabOwnerIndex.hasOwnerOutside
export const getTerminalTabOwners = sharedTerminalTabOwnerIndex.getOwners
export const getTerminalTabOwnerWorktreeId = sharedTerminalTabOwnerIndex.getOwner
export const adoptTerminalTabOwnerMetadataOnlyBuckets =
  sharedTerminalTabOwnerIndex.adoptMetadataOnlyBucketReplacements
export const getTerminalTab = sharedTerminalTabOwnerIndex.getTab
