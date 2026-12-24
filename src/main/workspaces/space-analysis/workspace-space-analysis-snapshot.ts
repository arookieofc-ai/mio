import { isRecord } from '../../../shared/validation/is-record'
import type {
  WorkspaceSpaceAnalysis,
  WorkspaceSpaceWorktree
} from '../../../shared/workspace-disk-space/workspace-space-types'
import {
  readSidecarSnapshot,
  sidecarSnapshotFile,
  writeSidecarSnapshot
} from '../../filesystem/sidecar-snapshot-file'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import {
  createWorkspaceSnapshotPruner,
  type WorkspaceSnapshotPruneTarget
} from '../cleanup/workspace-snapshot-prune-index'

const SNAPSHOT_FILE_NAME = 'mio-workspace-space-analysis.json'
const SNAPSHOT_VERSION = 3

export type WorkspaceSpaceAnalysisSnapshotPruneTarget = WorkspaceSnapshotPruneTarget

type PersistedWorkspaceSpaceAnalysisSnapshot = {
  version: number
  analysis: WorkspaceSpaceAnalysis
}

function isPersistableWorktreeRow(value: unknown): value is WorkspaceSpaceWorktree {
  if (!isRecord(value)) {
    return false
  }
  return (
    typeof value.worktreeId === 'string' &&
    typeof value.repoId === 'string' &&
    (value.executionHostId === undefined || typeof value.executionHostId === 'string') &&
    typeof value.status === 'string' &&
    typeof value.sizeBytes === 'number' &&
    typeof value.reclaimableBytes === 'number' &&
    Array.isArray(value.topLevelItems)
  )
}

function parseSnapshot(parsed: unknown): WorkspaceSpaceAnalysis | null {
  if (!isRecord(parsed) || parsed.version !== SNAPSHOT_VERSION) {
    return null
  }
  const analysis = parsed.analysis
  if (!isRecord(analysis)) {
    return null
  }
  if (
    typeof analysis.scannedAt !== 'number' ||
    typeof analysis.totalSizeBytes !== 'number' ||
    !Array.isArray(analysis.repos) ||
    !Array.isArray(analysis.worktrees) ||
    !analysis.worktrees.every(isPersistableWorktreeRow)
  ) {
    return null
  }
  return analysis as unknown as WorkspaceSpaceAnalysis
}

// Cached views need totals only; omit per-directory rows to keep large-fleet snapshots small.

export async function readWorkspaceSpaceAnalysisSnapshot(
  snapshotDirectory: string
): Promise<WorkspaceSpaceAnalysis | null> {
  try {
    return parseSnapshot(
      await readSidecarSnapshot(sidecarSnapshotFile(snapshotDirectory, SNAPSHOT_FILE_NAME))
    )
  } catch {
    return null
  }
}

async function writeSnapshot(file: string, analysis: WorkspaceSpaceAnalysis): Promise<void> {
  await writeSidecarSnapshot(file, {
    version: SNAPSHOT_VERSION,
    analysis
  } satisfies PersistedWorkspaceSpaceAnalysisSnapshot)
}

function withoutWorktreeRows(
  analysis: WorkspaceSpaceAnalysis,
  shouldRemove: (row: WorkspaceSpaceWorktree) => boolean
): WorkspaceSpaceAnalysis {
  const worktrees: WorkspaceSpaceWorktree[] = []
  const removedByRepo = new Map<
    string,
    {
      worktreeCount: number
      scannedWorktreeCount: number
      unavailableWorktreeCount: number
      totalSizeBytes: number
      reclaimableBytes: number
    }
  >()
  let removedCount = 0
  let scannedDelta = 0
  let unavailableDelta = 0
  let totalSizeDelta = 0
  let reclaimableDelta = 0

  for (const row of analysis.worktrees) {
    if (!shouldRemove(row)) {
      worktrees.push(row)
      continue
    }
    const scanned = row.status === 'ok' ? 1 : 0
    const unavailable = row.status === 'ok' ? 0 : 1
    removedCount += 1
    scannedDelta += scanned
    unavailableDelta += unavailable
    totalSizeDelta += row.sizeBytes
    reclaimableDelta += row.reclaimableBytes
    const key = analysisRepoKey(row)
    const delta = removedByRepo.get(key) ?? {
      worktreeCount: 0,
      scannedWorktreeCount: 0,
      unavailableWorktreeCount: 0,
      totalSizeBytes: 0,
      reclaimableBytes: 0
    }
    delta.worktreeCount += 1
    delta.scannedWorktreeCount += scanned
    delta.unavailableWorktreeCount += unavailable
    delta.totalSizeBytes += row.sizeBytes
    delta.reclaimableBytes += row.reclaimableBytes
    removedByRepo.set(key, delta)
  }
  if (removedCount === 0) {
    return analysis
  }
  return {
    ...analysis,
    worktrees,
    worktreeCount: Math.max(0, analysis.worktreeCount - removedCount),
    scannedWorktreeCount: Math.max(0, analysis.scannedWorktreeCount - scannedDelta),
    unavailableWorktreeCount: Math.max(0, analysis.unavailableWorktreeCount - unavailableDelta),
    totalSizeBytes: Math.max(0, analysis.totalSizeBytes - totalSizeDelta),
    reclaimableBytes: Math.max(0, analysis.reclaimableBytes - reclaimableDelta),
    repos: analysis.repos.map((repo) => {
      const delta = removedByRepo.get(analysisRepoKey(repo))
      return delta
        ? {
            ...repo,
            worktreeCount: Math.max(0, repo.worktreeCount - delta.worktreeCount),
            scannedWorktreeCount: Math.max(
              0,
              repo.scannedWorktreeCount - delta.scannedWorktreeCount
            ),
            unavailableWorktreeCount: Math.max(
              0,
              repo.unavailableWorktreeCount - delta.unavailableWorktreeCount
            ),
            totalSizeBytes: Math.max(0, repo.totalSizeBytes - delta.totalSizeBytes),
            reclaimableBytes: Math.max(0, repo.reclaimableBytes - delta.reclaimableBytes)
          }
        : repo
    })
  }
}

function analysisRepoKey(entry: { repoId: string; executionHostId?: ExecutionHostId }): string {
  return JSON.stringify([entry.executionHostId, entry.repoId])
}

export const {
  register: registerWorkspaceSpaceAnalysisSnapshotPruneTombstones,
  prune: pruneWorkspaceSpaceAnalysisSnapshots,
  finalize: finalizeWorkspaceSpaceAnalysisSnapshotPrunes
} = createWorkspaceSnapshotPruner({
  fileName: SNAPSHOT_FILE_NAME,
  read: readWorkspaceSpaceAnalysisSnapshot,
  write: writeSnapshot,
  withoutRows: withoutWorktreeRows,
  warning: '[workspace-space] failed to prune analysis snapshot:'
})

export async function pruneWorkspaceSpaceAnalysisSnapshot(
  snapshotDirectory: string,
  worktreeId: string,
  executionHostId?: ExecutionHostId
): Promise<void> {
  await pruneWorkspaceSpaceAnalysisSnapshots(snapshotDirectory, [{ worktreeId, executionHostId }])
}
