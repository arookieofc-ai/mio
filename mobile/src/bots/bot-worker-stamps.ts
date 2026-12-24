import type { FolderWorkspaceChildWorktrees } from '../../../src/shared/folder-workspace-child-worktrees'
import {
  getFolderWorkspaceChildWorktrees,
  getWorktreeActivityTime
} from '../../../src/shared/folder-workspace-child-worktrees'
import type { ExecutionHostId } from '../../../src/shared/execution-host/execution-host'
import { compareWorktreeDisplayName } from '../../../src/shared/worktree/display-name-order'
import { getWorktreeHostIdentity } from '../../../src/shared/worktree/host-qualified-identity'
import { lineageStoreKeyOfRow } from '../../../src/shared/worktree/lineage/cross-store-lineage-resolution'
import { isWorktreeRetiredByRemoval } from '../../../src/shared/worktree/removal/removal-visibility'
import type { Worktree } from '../../../src/shared/worktree/types'

/** Durable bot ownership newer hosts stamp on a workspace row; older Mio hosts omit it. */
export type MobileWorkspaceBotOwner = {
  installationId?: string
  botId: string
  how?: 'created' | 'handed-over'
  placement?: 'top-level'
  released?: true
  originChatSessionId?: string
}

export type MobileStampedWorktree = Worktree & { botOwner?: MobileWorkspaceBotOwner }

/** Reads the loosely typed wire field only when its identifying parts are present. */
export function readMobileBotOwner(row: unknown): MobileWorkspaceBotOwner | undefined {
  const value = (row as { botOwner?: unknown }).botOwner
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const owner = value as Record<string, unknown>
  if (typeof owner.botId !== 'string' || owner.botId.length === 0) {
    return undefined
  }
  return {
    ...(typeof owner.installationId === 'string' && owner.installationId.length > 0
      ? { installationId: owner.installationId }
      : {}),
    botId: owner.botId,
    ...(owner.how === 'created' || owner.how === 'handed-over' ? { how: owner.how } : {}),
    ...(owner.placement === 'top-level' ? { placement: 'top-level' as const } : {}),
    ...(owner.released === true ? { released: true as const } : {}),
    ...(typeof owner.originChatSessionId === 'string'
      ? { originChatSessionId: owner.originChatSessionId }
      : {})
  }
}

export type MobileBotOwnerMatchTarget = {
  botId: string
  hostId: ExecutionHostId
  installationId?: string
}

function botStampKey(installationId: string, botId: string): string {
  return `${installationId}\0${botId}`
}

function botStoreKey(hostId: Worktree['hostId'], botId: string): string | undefined {
  const store = lineageStoreKeyOfRow({ id: '', hostId })
  return store !== undefined ? `${store}\0${botId}` : undefined
}

/** Matches a stamped row by `(installationId, botId)`, falling back to same-store bot id. */
function createBotOwnerMatcher<T extends MobileBotOwnerMatchTarget>(
  targets: readonly T[]
): (row: Pick<MobileStampedWorktree, 'botOwner' | 'hostId'>) => T | undefined {
  const byQualified = new Map<string, T>()
  const byStore = new Map<string, T>()
  for (const target of targets) {
    if (target.installationId) {
      byQualified.set(botStampKey(target.installationId, target.botId), target)
    } else {
      const key = botStoreKey(target.hostId, target.botId)
      if (key !== undefined) {
        byStore.set(key, target)
      }
    }
  }
  return (row) => {
    const owner = row.botOwner
    if (!owner || owner.released) {
      return undefined
    }
    if (owner.installationId) {
      const exact = byQualified.get(botStampKey(owner.installationId, owner.botId))
      if (exact) {
        return exact
      }
    }
    const key = botStoreKey(row.hostId, owner.botId)
    return key !== undefined ? byStore.get(key) : undefined
  }
}

export type MobileBotWorkerStampedInput = {
  rows: readonly MobileStampedWorktree[]
  owner: MobileBotOwnerMatchTarget
}

/** Limits every bot's scan to rows stamped for it once newer hosts send those stamps. */
export function createMobileBotWorkerStampsLookup(
  rows: readonly MobileStampedWorktree[],
  ownerCount?: number
): (owner: MobileBotOwnerMatchTarget) => MobileBotWorkerStampedInput {
  if ((ownerCount !== undefined && ownerCount <= 1) || rows.length === 0) {
    return (owner) => ({ owner, rows })
  }
  let byInstallation: Map<string, MobileStampedWorktree[]> | undefined
  let byStore: Map<string, MobileStampedWorktree[]> | undefined
  const push = <K>(map: Map<K, MobileStampedWorktree[]>, key: K, row: MobileStampedWorktree) => {
    const existing = map.get(key)
    if (existing) {
      existing.push(row)
    } else {
      map.set(key, [row])
    }
  }
  return (owner) => {
    if (owner.installationId) {
      if (!byInstallation) {
        byInstallation = new Map()
        for (const row of rows) {
          if (row.botOwner?.installationId) {
            push(byInstallation, botStampKey(row.botOwner.installationId, row.botOwner.botId), row)
          }
        }
      }
      return {
        owner,
        rows: byInstallation.get(botStampKey(owner.installationId, owner.botId)) ?? []
      }
    }
    if (!byStore) {
      byStore = new Map()
      for (const row of rows) {
        if (row.botOwner) {
          const key = botStoreKey(row.hostId, row.botOwner.botId)
          if (key !== undefined) {
            push(byStore, key, row)
          }
        }
      }
    }
    const key = botStoreKey(owner.hostId, owner.botId)
    return { owner, rows: key === undefined ? [] : (byStore.get(key) ?? []) }
  }
}

function sortByRecentActivity(left: Worktree, right: Worktree): number {
  return (
    getWorktreeActivityTime(right) - getWorktreeActivityTime(left) ||
    compareWorktreeDisplayName(left, right)
  )
}

/** The shared folder walk, over roots already filtered to one bot. */
function buildMobileWorktreeLineageTree(
  roots: readonly MobileStampedWorktree[],
  childrenOf: (parent: MobileStampedWorktree) => readonly MobileStampedWorktree[]
): FolderWorkspaceChildWorktrees {
  const included = new Map<string, MobileStampedWorktree>()
  const queue = [...roots]
  for (const root of roots) {
    included.set(getWorktreeHostIdentity(root), root)
  }
  for (let index = 0; index < queue.length; index += 1) {
    for (const child of childrenOf(queue[index]!)) {
      const identity = getWorktreeHostIdentity(child)
      if (child.isArchived || included.has(identity)) {
        continue
      }
      included.set(identity, child)
      queue.push(child)
    }
  }

  const listedChildrenOf = (
    children: readonly MobileStampedWorktree[]
  ): MobileStampedWorktree[] => {
    const listed: MobileStampedWorktree[] = []
    const seen = new Set<string>()
    const visit = (child: MobileStampedWorktree): void => {
      const identity = getWorktreeHostIdentity(child)
      if (child.isArchived || !included.has(identity) || seen.has(identity)) {
        return
      }
      seen.add(identity)
      if (isWorktreeRetiredByRemoval(child)) {
        childrenOf(child).forEach(visit)
      } else {
        listed.push(child)
      }
    }
    children.forEach(visit)
    return listed.sort(sortByRecentActivity)
  }

  const descendantsByParentIdentity = new Map<string, Worktree[]>()
  for (const parent of included.values()) {
    if (isWorktreeRetiredByRemoval(parent)) {
      continue
    }
    const children = listedChildrenOf(childrenOf(parent))
    if (children.length > 0) {
      descendantsByParentIdentity.set(getWorktreeHostIdentity(parent), children)
    }
  }
  return {
    childWorktrees: listedChildrenOf(roots),
    lineageChildrenByParentIdentity: descendantsByParentIdentity
  }
}

/** One bot's workspaces: home children plus rows newer hosts stamped for it, nested once. */
export function getMobileBotWorkerWorktrees(
  home: { id: string; executionHostId?: ExecutionHostId },
  childrenByParentIdentity: ReadonlyMap<string, readonly MobileStampedWorktree[]>,
  stamped?: MobileBotWorkerStampedInput
): FolderWorkspaceChildWorktrees {
  const homeIdentity = getWorktreeHostIdentity({ id: home.id, hostId: home.executionHostId })
  if (!stamped) {
    return getFolderWorkspaceChildWorktrees(homeIdentity, childrenByParentIdentity)
  }
  const matchOwner = createBotOwnerMatcher([stamped.owner])
  const belongsToBot = (row: MobileStampedWorktree): boolean =>
    !row.isArchived && (!row.botOwner || Boolean(matchOwner(row)))
  const childrenOf = (parent: MobileStampedWorktree): MobileStampedWorktree[] =>
    (
      (childrenByParentIdentity.get(getWorktreeHostIdentity(parent)) ??
        []) as MobileStampedWorktree[]
    ).filter(belongsToBot)
  const homeChildren = (
    (childrenByParentIdentity.get(homeIdentity) ?? []) as MobileStampedWorktree[]
  ).filter(belongsToBot)
  const stampedRows = stamped.rows.filter(
    (row) =>
      !row.isArchived && getWorktreeHostIdentity(row) !== homeIdentity && Boolean(matchOwner(row))
  )
  if (stampedRows.length === 0) {
    return buildMobileWorktreeLineageTree(homeChildren, childrenOf)
  }

  const walk = (
    start: readonly MobileStampedWorktree[],
    seen: Set<string>,
    onChild?: (childId: string) => void
  ): void => {
    const queue = [...start]
    for (let index = 0; index < queue.length; index += 1) {
      const id = getWorktreeHostIdentity(queue[index]!)
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      for (const child of childrenOf(queue[index]!)) {
        const childId = getWorktreeHostIdentity(child)
        onChild?.(childId)
        if (!seen.has(childId)) {
          queue.push(child)
        }
      }
    }
  }

  const nested = new Set<string>()
  walk([...homeChildren, ...stampedRows], new Set(), (childId) => nested.add(childId))

  const roots: MobileStampedWorktree[] = []
  const reached = new Set<string>()
  const addRoot = (row: MobileStampedWorktree): void => {
    if (!reached.has(getWorktreeHostIdentity(row))) {
      roots.push(row)
      walk([row], reached)
    }
  }
  homeChildren.forEach(addRoot)
  stampedRows.filter((row) => !nested.has(getWorktreeHostIdentity(row))).forEach(addRoot)
  stampedRows.forEach(addRoot)
  return buildMobileWorktreeLineageTree(roots, childrenOf)
}
