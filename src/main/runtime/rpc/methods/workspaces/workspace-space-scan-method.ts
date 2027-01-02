import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { normalizeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type {
  WorkspaceSpaceAnalysis,
  WorkspaceSpaceRepoSummary,
  WorkspaceSpaceWorktree
} from '../../../../../shared/workspace-disk-space/workspace-space-types'
import { WorkspaceSpaceScanParams } from '../../../../../shared/rpc-contract/workspace-cleanup/workspace-space-scan-params'
import { scanLocalWorkspaceSpaceWorktree } from '../../../../workspaces/space-analysis/workspace-space-local-scan'
import type {
  WorkspaceSpaceRepoTarget,
  WorkspaceSpaceWorktreeTarget
} from '../../../../workspaces/space-analysis/workspace-space-worktree-row'
import { defineMethod } from '../../core'

type InputRepo = {
  id: string
  path: string
  displayName: string
  connectionId?: string | null
  executionHostId?: string | null
}

type InputWorktree = {
  id: string
  repoId: string
  displayName: string
  path: string
  branch: string
  isMainWorktree: boolean
  isSparse?: boolean
  lastActivityAt: number
  hostId?: string | null
}

function toScanRepo(input: InputRepo): WorkspaceSpaceRepoTarget {
  return {
    id: input.id,
    path: input.path,
    displayName: input.displayName,
    connectionId: input.connectionId ?? undefined,
    executionHostId: normalizeExecutionHostId(input.executionHostId) ?? undefined
  }
}

function toScanWorktree(input: InputWorktree): WorkspaceSpaceWorktreeTarget {
  return {
    id: input.id,
    repoId: input.repoId,
    displayName: input.displayName,
    path: input.path,
    branch: input.branch,
    isMainWorktree: input.isMainWorktree,
    isSparse: input.isSparse ?? false,
    locked: false,
    lastActivityAt: input.lastActivityAt,
    hostId: normalizeExecutionHostId(input.hostId) ?? undefined
  }
}

function hostIdFor(repo: InputRepo, worktree?: InputWorktree): ExecutionHostId {
  return (
    normalizeExecutionHostId(worktree?.hostId) ??
    normalizeExecutionHostId(repo.executionHostId) ??
    'local'
  )
}

export const WORKSPACE_SPACE_SCAN_METHOD = defineMethod({
  name: 'workspaceSpace.scan',
  permission: 'workspace',
  params: WorkspaceSpaceScanParams,
  handler: async (params, { signal }): Promise<WorkspaceSpaceAnalysis> => {
    const scannedAt = Date.now()
    const inputRepos: InputRepo[] = params?.repos ?? []
    const inputWorktrees: InputWorktree[] = params?.worktrees ?? []
    const rows: WorkspaceSpaceWorktree[] = []
    const repos: WorkspaceSpaceRepoSummary[] = []

    for (const inputRepo of inputRepos) {
      const repoWorktrees = inputWorktrees.filter((wt) => wt.repoId === inputRepo.id)
      const repoRows: WorkspaceSpaceWorktree[] = []
      const repoRecord = toScanRepo(inputRepo)
      for (const inputWorktree of repoWorktrees) {
        const scanned = await scanLocalWorkspaceSpaceWorktree(
          repoRecord,
          toScanWorktree(inputWorktree),
          scannedAt,
          null,
          signal
        )
        const executionHostId = hostIdFor(inputRepo, inputWorktree)
        const row: WorkspaceSpaceWorktree = {
          ...scanned,
          executionHostId,
          isRemote: executionHostId !== 'local'
        }
        repoRows.push(row)
        rows.push(row)
      }
      const repoHostId = hostIdFor(inputRepo)
      const scannedCount = repoRows.filter((row) => row.status === 'ok').length
      const unavailableCount = repoRows.length - scannedCount
      repos.push({
        repoId: inputRepo.id,
        executionHostId: repoHostId,
        displayName: inputRepo.displayName,
        path: inputRepo.path,
        isRemote: repoHostId !== 'local',
        worktreeCount: repoRows.length,
        scannedWorktreeCount: scannedCount,
        unavailableWorktreeCount: unavailableCount,
        totalSizeBytes: repoRows.reduce((sum, row) => sum + row.sizeBytes, 0),
        reclaimableBytes: repoRows.reduce((sum, row) => sum + row.reclaimableBytes, 0),
        error: null
      })
    }

    rows.sort(
      (left, right) =>
        right.sizeBytes - left.sizeBytes || left.displayName.localeCompare(right.displayName)
    )
    const scannedWorktreeCount = rows.filter((row) => row.status === 'ok').length
    return {
      scannedAt,
      totalSizeBytes: rows.reduce((sum, row) => sum + row.sizeBytes, 0),
      reclaimableBytes: rows.reduce((sum, row) => sum + row.reclaimableBytes, 0),
      worktreeCount: rows.length,
      scannedWorktreeCount,
      unavailableWorktreeCount: rows.length - scannedWorktreeCount,
      repos,
      worktrees: rows
    }
  }
})

export const WORKSPACE_SPACE_SCAN_METHODS = [WORKSPACE_SPACE_SCAN_METHOD] as const
