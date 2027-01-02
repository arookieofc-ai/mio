import type {
  WorkspaceSpaceAnalysis,
  WorkspaceSpaceAnalyzeInput,
  WorkspaceSpaceAnalyzeResult,
  WorkspaceSpaceDegradedReason,
  WorkspaceSpaceRepoSummary,
  WorkspaceSpaceWorktree
} from '../../../../shared/workspace-disk-space/workspace-space-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { isRecord } from '../../../../shared/validation/is-record'
import { invokeNative } from '../tauri-native-host'
import { getClientForEnvironment, resolveEnvironment } from '../runtime/client/web-runtime-session'

function repoExecutionHostId(repo: WorkspaceSpaceAnalyzeInput['repos'][number]): ExecutionHostId {
  const normalized = normalizeExecutionHostId(repo.executionHostId)
  if (normalized) {
    return normalized
  }
  if (repo.connectionId) {
    return `ssh:${encodeURIComponent(repo.connectionId)}`
  }
  return LOCAL_EXECUTION_HOST_ID
}

function isWorkspaceSpaceAnalysis(value: unknown): value is WorkspaceSpaceAnalysis {
  return (
    isRecord(value) &&
    typeof value.scannedAt === 'number' &&
    typeof value.totalSizeBytes === 'number' &&
    Array.isArray(value.repos) &&
    Array.isArray(value.worktrees)
  )
}

function buildDegradedRemotePart(
  repos: WorkspaceSpaceAnalyzeInput['repos'],
  worktrees: WorkspaceSpaceAnalyzeInput['worktrees'],
  hostId: ExecutionHostId,
  degradedReason: WorkspaceSpaceDegradedReason,
  error: string,
  scannedAt: number
): WorkspaceSpaceAnalysis {
  const rows: WorkspaceSpaceWorktree[] = []
  const repoSummaries: WorkspaceSpaceRepoSummary[] = []
  let unavailableCount = 0

  for (const repo of repos) {
    const repoWorktrees = worktrees.filter((wt) => wt.repoId === repo.id)
    for (const worktree of repoWorktrees) {
      unavailableCount += 1
      rows.push({
        worktreeId: worktree.id,
        repoId: repo.id,
        executionHostId: normalizeExecutionHostId(worktree.hostId) ?? hostId,
        repoDisplayName: repo.displayName,
        repoPath: repo.path,
        displayName: worktree.displayName,
        path: worktree.path,
        branch: worktree.branch,
        isMainWorktree: worktree.isMainWorktree,
        isRemote: true,
        isSparse: worktree.isSparse ?? false,
        canDelete: !worktree.isMainWorktree,
        lastActivityAt: worktree.lastActivityAt,
        status: 'unavailable',
        degradedReason,
        error,
        scannedAt,
        sizeBytes: 0,
        reclaimableBytes: 0,
        skippedEntryCount: 0,
        topLevelItems: [],
        omittedTopLevelItemCount: 0,
        omittedTopLevelSizeBytes: 0
      })
    }
    const repoError = repoWorktrees.length === 0 ? error : null
    if (repoError) {
      unavailableCount += 1
    }
    repoSummaries.push({
      repoId: repo.id,
      executionHostId: hostId,
      displayName: repo.displayName,
      path: repo.path,
      isRemote: true,
      worktreeCount: repoWorktrees.length,
      scannedWorktreeCount: 0,
      unavailableWorktreeCount: repoWorktrees.length + (repoError ? 1 : 0),
      totalSizeBytes: 0,
      reclaimableBytes: 0,
      error: repoError
    })
  }

  return {
    scannedAt,
    totalSizeBytes: 0,
    reclaimableBytes: 0,
    worktreeCount: rows.length,
    scannedWorktreeCount: 0,
    unavailableWorktreeCount: unavailableCount,
    repos: repoSummaries,
    worktrees: rows
  }
}

export function mergeWorkspaceSpaceAnalyses(
  parts: readonly WorkspaceSpaceAnalysis[],
  scannedAt: number
): WorkspaceSpaceAnalysis {
  const repos = parts.flatMap((part) => part.repos)
  const worktrees = parts
    .flatMap((part) => part.worktrees)
    .sort(
      (left, right) =>
        right.sizeBytes - left.sizeBytes || left.displayName.localeCompare(right.displayName)
    )
  const scannedWorktreeCount = worktrees.filter((row) => row.status === 'ok').length
  const unavailableWorktreeCount =
    worktrees.filter((row) => row.status !== 'ok').length +
    repos.filter((repo) => repo.error !== null && repo.worktreeCount === 0).length
  return {
    scannedAt,
    totalSizeBytes: worktrees.reduce((sum, row) => sum + row.sizeBytes, 0),
    reclaimableBytes: worktrees.reduce((sum, row) => sum + row.reclaimableBytes, 0),
    worktreeCount: worktrees.length,
    scannedWorktreeCount,
    unavailableWorktreeCount,
    repos,
    worktrees
  }
}

async function scanRemoteRuntimeWorkspaceSpace(
  environmentId: string,
  hostId: ExecutionHostId,
  repos: WorkspaceSpaceAnalyzeInput['repos'],
  worktrees: WorkspaceSpaceAnalyzeInput['worktrees'],
  scannedAt: number
): Promise<WorkspaceSpaceAnalysis> {
  try {
    const environment = resolveEnvironment(environmentId)
    const client = getClientForEnvironment(environment)
    const response: unknown = await client.call('workspaceSpace.scan', { repos, worktrees })
    if (isRecord(response) && response.ok === true && isWorkspaceSpaceAnalysis(response.result)) {
      return response.result
    }
    const errorMessage =
      isRecord(response) && isRecord(response.error) && typeof response.error.message === 'string'
        ? response.error.message
        : 'Remote workspace storage scan failed on the connected runtime host.'
    return buildDegradedRemotePart(
      repos,
      worktrees,
      hostId,
      'remote-scan-failed',
      errorMessage,
      scannedAt
    )
  } catch {
    return buildDegradedRemotePart(
      repos,
      worktrees,
      hostId,
      'remote-runtime-unconnected',
      'Remote workspace storage scan is unavailable while this host is disconnected.',
      scannedAt
    )
  }
}

export async function analyzeTauriWorkspaceSpace(
  input?: WorkspaceSpaceAnalyzeInput
): Promise<WorkspaceSpaceAnalyzeResult> {
  const normalizedInput: WorkspaceSpaceAnalyzeInput = input ?? { repos: [], worktrees: [] }
  const localRepos: WorkspaceSpaceAnalyzeInput['repos'] = []
  const remoteByHost = new Map<
    ExecutionHostId,
    { environmentId: string | null; repos: WorkspaceSpaceAnalyzeInput['repos'] }
  >()

  for (const repo of normalizedInput.repos) {
    const hostId = repoExecutionHostId(repo)
    const parsed = parseExecutionHostId(hostId)
    if (!parsed || parsed.kind === 'local') {
      localRepos.push(repo)
      continue
    }
    const bucket = remoteByHost.get(hostId) ?? {
      environmentId: parsed.kind === 'runtime' ? parsed.environmentId : null,
      repos: []
    }
    bucket.repos.push(repo)
    remoteByHost.set(hostId, bucket)
  }

  const localRepoIds = new Set(localRepos.map((repo) => repo.id))
  const localWorktrees = normalizedInput.worktrees.filter((wt) => localRepoIds.has(wt.repoId))
  const scannedAt = Date.now()
  const parts: WorkspaceSpaceAnalysis[] = []

  if (localRepos.length > 0 || remoteByHost.size === 0) {
    const localResult = await invokeNative<WorkspaceSpaceAnalyzeResult>(
      'mio_workspace_space_analyze',
      { input: { repos: localRepos, worktrees: localWorktrees } }
    )
    if (!localResult.ok) {
      return localResult
    }
    parts.push(localResult.analysis)
  }

  const remoteScans = [...remoteByHost.entries()].map(async ([hostId, bucket]) => {
    const repoIds = new Set(bucket.repos.map((repo) => repo.id))
    const hostWorktrees = normalizedInput.worktrees.filter((wt) => repoIds.has(wt.repoId))
    if (bucket.environmentId) {
      return scanRemoteRuntimeWorkspaceSpace(
        bucket.environmentId,
        hostId,
        bucket.repos,
        hostWorktrees,
        scannedAt
      )
    }
    return buildDegradedRemotePart(
      bucket.repos,
      hostWorktrees,
      hostId,
      'ssh-remote-scan-unavailable',
      'Remote SSH workspace storage scan is unavailable without a remote Mio runtime.',
      scannedAt
    )
  })
  parts.push(...(await Promise.all(remoteScans)))

  return {
    ok: true,
    analysis: parts.length === 1 ? parts[0] : mergeWorkspaceSpaceAnalyses(parts, scannedAt)
  }
}
