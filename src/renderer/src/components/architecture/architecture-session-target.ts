import {
  getRuntimePathBasename,
  isPathInsideOrEqual,
  normalizeRuntimePathForComparison,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import { summarizedToolEditFiles } from '../../../../shared/native-chat/tools/native-chat-edit-cards'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import { aggregateChatTurnDiffFiles } from '@/store/native-chat/chat-turn-diffs-summary'
import type { StructuredSessionLaunchDirectory } from '@/store/slices/agent-status/structured-sessions/structured-session-launch-directories'
import { isNestedWorktreePath } from '../file-actions/quick-open/quick-open-nested-worktrees'
import { buildArchitectureWorkspaceKey, type ArchitectureWorkspace } from './architecture-snapshot'

export type ArchitectureCandidateWorktree = {
  id: string
  path: string
  hostId?: string | null
  instanceId?: string | null
  displayName?: string | null
  isFolder: boolean
}

export type ResolvedArchitectureTarget = {
  worktree: ArchitectureCandidateWorktree
  scanPath: string
  name: string
  excludePaths: string[]
}

function normalizedHostId(hostId?: string | null): string {
  return hostId || LOCAL_EXECUTION_HOST_ID
}

function samePath(left: string, right: string): boolean {
  return normalizeRuntimePathForComparison(left) === normalizeRuntimePathForComparison(right)
}

function findMostSpecificOwner(
  targetPath: string,
  candidates: readonly ArchitectureCandidateWorktree[]
): ArchitectureCandidateWorktree | null {
  let winner: ArchitectureCandidateWorktree | null = null
  let winnerLength = -1
  for (const candidate of candidates) {
    if (!candidate.path || isFloatingWorkspaceId(candidate.id)) {
      continue
    }
    if (!isPathInsideOrEqual(candidate.path, targetPath)) {
      continue
    }
    const normalizedLength = normalizeRuntimePathForComparison(candidate.path).length
    if (normalizedLength > winnerLength) {
      winner = candidate
      winnerLength = normalizedLength
    }
  }
  return winner
}

function formatTargetName(worktree: ArchitectureCandidateWorktree, scanPath: string): string {
  const baseName = worktree.displayName || getRuntimePathBasename(worktree.path)
  const subpath = relativePathInsideRoot(worktree.path, scanPath)
  if (!subpath) {
    return baseName || getRuntimePathBasename(scanPath)
  }
  return baseName ? `${baseName}/${subpath}` : subpath
}

export function nestedExcludePathsForScan(
  scanPath: string,
  candidates: readonly ArchitectureCandidateWorktree[],
  hostId?: string | null
): string[] {
  const expectedHost = normalizedHostId(hostId)
  const unique = new Set<string>()
  for (const candidate of candidates) {
    if (
      !candidate.path ||
      isFloatingWorkspaceId(candidate.id) ||
      normalizedHostId(candidate.hostId) !== expectedHost
    ) {
      continue
    }
    if (isNestedWorktreePath(scanPath, candidate.path)) {
      unique.add(candidate.path)
    }
  }
  return [...unique].sort()
}

function buildResolvedTarget(
  worktree: ArchitectureCandidateWorktree,
  scanPath: string,
  sameHostCandidates: readonly ArchitectureCandidateWorktree[]
): ResolvedArchitectureTarget {
  return {
    worktree,
    scanPath,
    name: formatTargetName(worktree, scanPath),
    excludePaths: nestedExcludePathsForScan(scanPath, sameHostCandidates, worktree.hostId)
  }
}

export function resolveSessionArchitectureTarget(input: {
  activeWorktree: ArchitectureCandidateWorktree | null
  knownWorktrees: readonly ArchitectureCandidateWorktree[]
  launchDirectory?: string | null
  editedPaths?: readonly string[]
  allowFloatingLocal?: boolean
}): ResolvedArchitectureTarget | null {
  const {
    activeWorktree,
    knownWorktrees,
    launchDirectory,
    editedPaths = [],
    allowFloatingLocal
  } = input
  const hostId = normalizedHostId(activeWorktree?.hostId)
  const sameHost = knownWorktrees.filter(
    (item) =>
      item.path && !isFloatingWorkspaceId(item.id) && normalizedHostId(item.hostId) === hostId
  )
  const allSameHost =
    activeWorktree &&
    activeWorktree.path &&
    !isFloatingWorkspaceId(activeWorktree.id) &&
    !sameHost.some(
      (item) => item.id === activeWorktree.id && samePath(item.path, activeWorktree.path)
    )
      ? [activeWorktree, ...sameHost]
      : sameHost
  const isFloatingActive = Boolean(activeWorktree && isFloatingWorkspaceId(activeWorktree.id))

  if (
    launchDirectory &&
    (!activeWorktree || isFloatingActive || !samePath(launchDirectory, activeWorktree.path))
  ) {
    const owner = findMostSpecificOwner(launchDirectory, allSameHost)
    if (owner) {
      return buildResolvedTarget(owner, launchDirectory, allSameHost)
    }
    if (isFloatingActive && activeWorktree && allowFloatingLocal) {
      const floatingTarget: ArchitectureCandidateWorktree = {
        ...activeWorktree,
        path: launchDirectory,
        displayName: getRuntimePathBasename(launchDirectory),
        isFolder: true
      }
      return buildResolvedTarget(floatingTarget, launchDirectory, allSameHost)
    }
  }

  if (editedPaths.length > 0 && allSameHost.length > 0) {
    const activeOwned =
      activeWorktree && !isFloatingActive
        ? editedPaths.some(
            (path) => findMostSpecificOwner(path, allSameHost)?.id === activeWorktree.id
          )
        : false
    if (!activeOwned) {
      const counts = new Map<string, { candidate: ArchitectureCandidateWorktree; count: number }>()
      for (const path of editedPaths) {
        const owner = findMostSpecificOwner(path, allSameHost)
        if (!owner) {
          continue
        }
        const entry = counts.get(owner.id)
        if (entry) {
          entry.count++
        } else {
          counts.set(owner.id, { candidate: owner, count: 1 })
        }
      }
      const ranked = [...counts.values()].sort((a, b) => b.count - a.count)
      if (ranked.length === 1 || (ranked.length > 1 && ranked[0].count > ranked[1].count)) {
        const winner = ranked[0].candidate
        return buildResolvedTarget(winner, winner.path, allSameHost)
      }
    }
  }

  if (!activeWorktree || !activeWorktree.path || isFloatingActive) {
    return null
  }
  return buildResolvedTarget(activeWorktree, activeWorktree.path, allSameHost)
}

export type ArchitectureSessionContext = {
  hostId?: string | null
  instanceId?: string | null
  knownWorktrees: readonly ArchitectureCandidateWorktree[]
  focusedChatTabId: string | null
}

function resolveSessionEditedAbsolutePaths(
  record: ChatTurnDiffSessionRecord,
  turn: string | null,
  fallbackBase: string
): string[] {
  const diff = turn ? record.turnDiffs.get(turn) : null
  if (turn && !diff) {
    return []
  }
  const base =
    record.fileLinkContext?.pathBase || record.fileLinkContext?.worktreePath || fallbackBase
  const changes = diff?.files ?? aggregateChatTurnDiffFiles(record)
  const paths: string[] = []
  for (const { path, edits } of changes) {
    paths.push(resolveRuntimePath(base, path))
    const oldPath = edits
      .map(({ call, result, fileIndex }) => summarizedToolEditFiles(call, result)?.[fileIndex])
      .find((edit) => edit?.oldPath)?.oldPath
    if (oldPath) {
      paths.push(resolveRuntimePath(base, oldPath))
    }
  }
  return paths
}

function resolvePinnedLaunchDirectory(
  launchDirectories: Record<string, StructuredSessionLaunchDirectory>,
  tabs: readonly { id: string; entityId?: string }[] | undefined,
  tabId: string | null,
  sessionId: string | null | undefined
): string | null {
  if (!tabId) {
    return null
  }
  const pinned = launchDirectories[tabId]
  if (!pinned?.launchDirectory) {
    return null
  }
  if (sessionId) {
    return pinned.sessionId === sessionId ? pinned.launchDirectory : null
  }
  const tab = tabs?.find((item) => item.id === tabId)
  return !tab?.entityId || pinned.sessionId === tab.entityId ? pinned.launchDirectory : null
}

export function resolveEffectiveArchitectureWorkspace(input: {
  workspace: ArchitectureWorkspace
  sessionContext?: ArchitectureSessionContext
  isGit: boolean
  scopeKey: string
  turn: string | null
  record?: ChatTurnDiffSessionRecord
  tabs?: readonly { id: string; entityId?: string }[]
  launchDirectories: Record<string, StructuredSessionLaunchDirectory>
}): ArchitectureWorkspace {
  const { workspace, sessionContext, isGit, scopeKey, turn, record, tabs, launchDirectories } =
    input
  if (!sessionContext || isGit) {
    return workspace
  }
  const launchDirectory = record
    ? (resolvePinnedLaunchDirectory(launchDirectories, tabs, record.tabId, record.sessionId) ??
      record.fileLinkContext?.pathBase ??
      null)
    : scopeKey === 'overview'
      ? resolvePinnedLaunchDirectory(launchDirectories, tabs, sessionContext.focusedChatTabId, null)
      : null
  const editedPaths = record
    ? resolveSessionEditedAbsolutePaths(record, turn, workspace.worktreePath)
    : []
  const resolved = resolveSessionArchitectureTarget({
    activeWorktree: {
      id: workspace.worktreeId,
      path: workspace.worktreePath,
      hostId: sessionContext.hostId,
      instanceId: sessionContext.instanceId,
      displayName: workspace.name,
      isFolder: workspace.isFolder
    },
    knownWorktrees: sessionContext.knownWorktrees,
    launchDirectory,
    editedPaths,
    allowFloatingLocal: workspace.target.kind === 'local'
  })
  if (!resolved) {
    return workspace
  }
  const nextWorktree = resolved.worktree
  const nextKey = buildArchitectureWorkspaceKey({
    hostId: nextWorktree.hostId ?? sessionContext.hostId,
    target: workspace.target,
    worktreeId: nextWorktree.id,
    instanceId: nextWorktree.instanceId,
    worktreePath: nextWorktree.path,
    scanPath: resolved.scanPath,
    pairingRevision: workspace.pairingRevision
  })
  if (
    nextKey === workspace.key &&
    resolved.name === workspace.name &&
    JSON.stringify(resolved.excludePaths) === JSON.stringify(workspace.excludePaths ?? [])
  ) {
    return workspace
  }
  return {
    ...workspace,
    worktreeId: nextWorktree.id,
    worktreePath: nextWorktree.path,
    scanPath: resolved.scanPath,
    excludePaths: resolved.excludePaths,
    isFolder: nextWorktree.isFolder,
    name: resolved.name,
    key: nextKey
  }
}
