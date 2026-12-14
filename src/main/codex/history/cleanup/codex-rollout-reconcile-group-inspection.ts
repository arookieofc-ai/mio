import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import type { CodexStateThreadDescendant } from '../../../foreign-sqlite-readers/foreign-sqlite-reader-protocol'
import { codexRolloutThreadId } from './codex-rollout-names'
import { isOutsideProtectedRoots, type ProtectedRoot } from './codex-rollout-protected-roots'
import {
  reconcileErrorMessage,
  reconcilePathKey,
  reconcileRealpathUnlessAbsent,
  rolloutPathWithZstTwin,
  type DbGroup
} from './codex-rollout-state-db-groups'
import type { GroupInspectOutcome, TrackedChildFile } from './codex-rollout-reconcile-checks'

async function readGroupPaths(group: DbGroup): Promise<string[] | Error> {
  const paths: string[] = []
  for (const state of group.entries) {
    const realPath = await reconcileRealpathUnlessAbsent(state.path)
    if (realPath instanceof Error) {
      return realPath
    }
    if (realPath !== null) {
      paths.push(reconcilePathKey(realPath))
    }
  }
  return paths
}

async function blockUnownedArchivedSiblings(
  group: DbGroup,
  sessionId: string,
  groupPaths: ReadonlySet<string>
): Promise<'protected' | 'unreadable' | null> {
  for (const { homePath } of group.homes) {
    const archived = await readdir(join(homePath, 'archived_sessions')).catch((error: unknown) =>
      isDefinitiveAbsence(error) ? [] : null
    )
    if (archived === null) {
      return 'unreadable'
    }
    for (const name of archived) {
      if (codexRolloutThreadId(name) !== sessionId) {
        continue
      }
      const realPath = await reconcileRealpathUnlessAbsent(
        join(homePath, 'archived_sessions', name)
      )
      if (realPath instanceof Error) {
        return 'unreadable'
      }
      if (realPath !== null && !groupPaths.has(reconcilePathKey(realPath))) {
        return 'protected'
      }
    }
  }
  return null
}

async function inspectRolloutPathOwnership(
  rolloutPath: string,
  groupPaths: ReadonlySet<string>,
  protectedRoots: readonly ProtectedRoot[]
): Promise<'ok' | 'protected' | 'outsideGroup' | 'unreadable'> {
  const results = await Promise.all(
    rolloutPathWithZstTwin(rolloutPath).map(async (path) => {
      if (!(await isOutsideProtectedRoots(path, protectedRoots))) {
        return 'protected' as const
      }
      const realPath = await reconcileRealpathUnlessAbsent(path)
      if (realPath instanceof Error) {
        return 'unreadable' as const
      }
      return realPath !== null && !groupPaths.has(reconcilePathKey(realPath))
        ? ('outsideGroup' as const)
        : ('ok' as const)
    })
  )
  return results.includes('protected')
    ? 'protected'
    : results.includes('unreadable')
      ? 'unreadable'
      : results.includes('outsideGroup')
        ? 'outsideGroup'
        : 'ok'
}

export async function inspectReconcileDbGroup(args: {
  group: DbGroup
  sessionId: string
  isReverted: boolean
  protectedRoots: readonly ProtectedRoot[]
  readInfo: (
    dbPath: string,
    threadId: string
  ) => Promise<
    | { ok: true; rolloutPath: string | null; children: CodexStateThreadDescendant[] }
    | { ok: false; error: string }
  >
  isPendingTargetThread?: (id: string) => boolean
  shouldDeletePath?: (path: string) => Promise<boolean>
  prepareChildren?: (threadIds: readonly string[]) => Promise<void>
  isChildOpen?: (id: string) => Promise<boolean>
  isChildReferenced?: (child: CodexStateThreadDescendant) => Promise<boolean>
}): Promise<GroupInspectOutcome> {
  if (!(await isOutsideProtectedRoots(args.group.stateDbPath, args.protectedRoots))) {
    return { kind: 'blocked', block: 'protected' }
  }
  const info = await args.readInfo(args.group.stateDbPath, args.sessionId)
  if (!info.ok) {
    return { kind: 'unreadable', error: info.error }
  }
  const paths = await readGroupPaths(args.group)
  if (paths instanceof Error) {
    return { kind: 'unreadable', error: reconcileErrorMessage(paths) }
  }
  const groupPaths = new Set(paths)
  const archived = await blockUnownedArchivedSiblings(args.group, args.sessionId, groupPaths)
  if (archived === 'unreadable') {
    return { kind: 'unreadable', error: 'Could not list archived_sessions.' }
  }
  if (archived) {
    return { kind: 'blocked', block: archived }
  }
  if (info.rolloutPath) {
    const ownership = await inspectRolloutPathOwnership(
      info.rolloutPath,
      groupPaths,
      args.protectedRoots
    )
    if (ownership === 'unreadable') {
      return { kind: 'unreadable', error: 'Could not resolve state database rollout path.' }
    }
    if (ownership === 'protected') {
      return { kind: 'blocked', block: 'protected' }
    }
    if (args.isReverted) {
      return ownership === 'outsideGroup'
        ? { kind: 'ok', tracked: [], children: [] }
        : { kind: 'blocked', block: 'protected' }
    }
    if (ownership === 'outsideGroup') {
      return { kind: 'blocked', block: 'protected' }
    }
  } else if (args.isReverted) {
    return { kind: 'ok', tracked: [], children: [] }
  }
  if (info.children.length === 0) {
    return { kind: 'ok', tracked: [], children: [] }
  }
  const childIds = [
    ...new Set(
      info.children.map((child) => child.id).filter((id) => !args.isPendingTargetThread?.(id))
    )
  ]
  if (childIds.length > 0 && args.prepareChildren) {
    await args.prepareChildren(childIds)
  }
  return vetSpawnedChildDescendants({
    group: args.group,
    children: info.children,
    protectedRoots: args.protectedRoots,
    isPendingTargetThread: args.isPendingTargetThread,
    shouldDeletePath: args.shouldDeletePath,
    isChildOpen: args.isChildOpen,
    isChildReferenced: args.isChildReferenced
  })
}

export async function vetSpawnedChildDescendants(args: {
  group: DbGroup
  children: readonly CodexStateThreadDescendant[]
  protectedRoots: readonly ProtectedRoot[]
  isPendingTargetThread?: (id: string) => boolean
  shouldDeletePath?: (path: string) => Promise<boolean>
  isChildOpen?: (id: string) => Promise<boolean>
  isChildReferenced?: (child: CodexStateThreadDescendant) => Promise<boolean>
}): Promise<GroupInspectOutcome> {
  const tracked = new Map<string, TrackedChildFile>()
  const children: [string, string][] = []
  for (const child of args.children) {
    if (args.isPendingTargetThread?.(child.id)) {
      return { kind: 'blocked', block: { waitOn: `spawn:${child.id}` } }
    }
    if (
      !child.rolloutPath ||
      (args.isChildOpen && (await args.isChildOpen(child.id))) ||
      (args.isChildReferenced && (await args.isChildReferenced(child)))
    ) {
      return { kind: 'blocked', block: 'spawnedChild' }
    }
    for (const path of new Set(rolloutPathWithZstTwin(child.rolloutPath))) {
      if (!(await isOutsideProtectedRoots(path, args.protectedRoots))) {
        return { kind: 'blocked', block: 'spawnedChild' }
      }
      const entry = await lstat(path, { bigint: true }).catch(() => null)
      if (!entry) {
        continue
      }
      if (!entry.isFile() || (args.shouldDeletePath && !(await args.shouldDeletePath(path)))) {
        return { kind: 'blocked', block: 'spawnedChild' }
      }
      tracked.set(reconcilePathKey(path), {
        path,
        size: Number(entry.size),
        content: entry.ino === 0n ? `path:${path}` : `${entry.dev}:${entry.ino}`,
        nlink: entry.nlink
      })
    }
    children.push([child.id, child.rolloutPath])
  }
  return { kind: 'ok', tracked: [...tracked.values()], children }
}
