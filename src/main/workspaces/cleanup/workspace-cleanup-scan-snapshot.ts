import { isRecord } from '../../../shared/validation/is-record'
import {
  WORKSPACE_CLEANUP_CLASSIFIER_VERSION,
  type WorkspaceCleanupCandidate,
  type WorkspaceCleanupScanArgs,
  type WorkspaceCleanupScanResult
} from '../../../shared/workspace-cleanup/workspace-cleanup'
import {
  readSidecarSnapshot,
  sidecarSnapshotFile,
  withSidecarSnapshotQueue,
  writeSidecarSnapshot
} from '../../filesystem/sidecar-snapshot-file'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import {
  createWorkspaceSnapshotPruner,
  workspaceSnapshotPruneMatchesKey,
  type WorkspaceSnapshotPruneTarget
} from './workspace-snapshot-prune-index'
import { withRefusedRepoRowsKept } from './workspace-cleanup-refused-repo-rows'

const SNAPSHOT_FILE_NAME = 'mio-workspace-cleanup-scan.json'
const SNAPSHOT_VERSION = 3

export type WorkspaceCleanupScanSnapshotPruneTarget = WorkspaceSnapshotPruneTarget

type PersistedWorkspaceCleanupScanSnapshot = {
  version: number
  argsFingerprint: string
  result: WorkspaceCleanupScanResult
}

/** Classifier changes invalidate cached tiers and blockers. */
export function workspaceCleanupScanSnapshotFingerprint(): string {
  return `classifier:${WORKSPACE_CLEANUP_CLASSIFIER_VERSION}|includeAllWorkspaces`
}

function isPersistableCandidate(value: unknown): value is WorkspaceCleanupCandidate {
  if (!isRecord(value)) {
    return false
  }
  return (
    typeof value.worktreeId === 'string' &&
    typeof value.repoId === 'string' &&
    typeof value.fingerprint === 'string' &&
    (value.connectionId === null || typeof value.connectionId === 'string') &&
    typeof value.executionHostId === 'string' &&
    Array.isArray(value.reasons) &&
    Array.isArray(value.blockers) &&
    isRecord(value.git) &&
    isRecord(value.localContext)
  )
}

function parseSnapshot(parsed: unknown): WorkspaceCleanupScanResult | null {
  if (!isRecord(parsed)) {
    return null
  }
  if (parsed.version !== SNAPSHOT_VERSION) {
    return null
  }
  if (parsed.argsFingerprint !== workspaceCleanupScanSnapshotFingerprint()) {
    return null
  }
  const result = parsed.result
  if (!isRecord(result)) {
    return null
  }
  if (
    typeof result.scannedAt !== 'number' ||
    !Array.isArray(result.candidates) ||
    !Array.isArray(result.errors) ||
    !result.candidates.every(isPersistableCandidate)
  ) {
    return null
  }
  return result as unknown as WorkspaceCleanupScanResult
}

export async function readWorkspaceCleanupScanSnapshot(
  snapshotDirectory: string
): Promise<WorkspaceCleanupScanResult | null> {
  try {
    return parseSnapshot(
      await readSidecarSnapshot(sidecarSnapshotFile(snapshotDirectory, SNAPSHOT_FILE_NAME))
    )
  } catch {
    return null
  }
}

async function writeSnapshot(file: string, result: WorkspaceCleanupScanResult): Promise<void> {
  await writeSidecarSnapshot(file, {
    version: SNAPSHOT_VERSION,
    argsFingerprint: workspaceCleanupScanSnapshotFingerprint(),
    result
  } satisfies PersistedWorkspaceCleanupScanSnapshot)
}

function patchCandidates(
  existing: WorkspaceCleanupScanResult,
  fresh: WorkspaceCleanupCandidate[]
): WorkspaceCleanupScanResult {
  const freshById = new Map(fresh.map((candidate) => [candidateSnapshotKey(candidate), candidate]))
  const candidates = existing.candidates.map((candidate) => {
    const key = candidateSnapshotKey(candidate)
    const replacement = freshById.get(key)
    freshById.delete(key)
    return replacement ?? candidate
  })
  candidates.push(...freshById.values())
  // Only a full scan may advance fleet-wide freshness.
  return { ...existing, candidates }
}

function candidateSnapshotKey(
  candidate: Pick<WorkspaceCleanupCandidate, 'executionHostId' | 'worktreeId'>
): string {
  return `${candidate.executionHostId ?? 'local'}\0${candidate.worktreeId}`
}

const scanSnapshotPruner = createWorkspaceSnapshotPruner<WorkspaceCleanupScanResult>({
  fileName: SNAPSHOT_FILE_NAME,
  read: readWorkspaceCleanupScanSnapshot,
  write: writeSnapshot,
  withoutRows: (result, matches) => {
    const candidates = result.candidates.filter((candidate) => !matches(candidate))
    return candidates.length === result.candidates.length ? result : { ...result, candidates }
  },
  warning: '[workspace-cleanup] failed to prune scan snapshot:'
})

export const {
  register: registerWorkspaceCleanupScanSnapshotPruneTombstones,
  prune: pruneWorkspaceCleanupScanSnapshots,
  finalize: finalizeWorkspaceCleanupScanSnapshotPrunes
} = scanSnapshotPruner

function excludeRowsPrunedDuringScan(
  file: string,
  result: WorkspaceCleanupScanResult
): WorkspaceCleanupScanResult {
  const prunedKeys = scanSnapshotPruner.activeKeys(file, result.scannedAt)
  if (prunedKeys.size === 0) {
    return result
  }
  const candidates = result.candidates.filter(
    (candidate) =>
      ![...prunedKeys].some((key) =>
        workspaceSnapshotPruneMatchesKey(key, candidate.worktreeId, candidate.executionHostId)
      )
  )
  return candidates.length === result.candidates.length ? result : { ...result, candidates }
}

function supersededPruneKeys(result: WorkspaceCleanupScanResult): Set<string> {
  return new Set(
    result.candidates.flatMap((candidate) => [
      `${candidate.executionHostId ?? '*'}\0${candidate.worktreeId}`,
      `*\0${candidate.worktreeId}`
    ])
  )
}

// Avoid reading and parsing the full snapshot just to compare scan times.
const lastPersistedScannedAtByFile = new Map<string, number>()
const MAX_PERSISTED_SCAN_FILES = 512

function prunePersistedScanTimes(): void {
  while (lastPersistedScannedAtByFile.size > MAX_PERSISTED_SCAN_FILES) {
    const oldest = lastPersistedScannedAtByFile.keys().next()
    if (oldest.done) {
      return
    }
    lastPersistedScannedAtByFile.delete(oldest.value)
  }
}

export async function persistWorkspaceCleanupScanResult(
  snapshotDirectory: string,
  args: WorkspaceCleanupScanArgs,
  result: WorkspaceCleanupScanResult
): Promise<WorkspaceCleanupScanResult> {
  const file = sidecarSnapshotFile(snapshotDirectory, SNAPSHOT_FILE_NAME)
  // The scan's reply: it gains a refused repo's kept rows, so the dialog shows what the snapshot keeps.
  let shown = result
  try {
    await withSidecarSnapshotQueue(file, async () => {
      const filteredResult = excludeRowsPrunedDuringScan(file, result)
      // Even an empty worktreeIds array scopes the scan; it cannot replace the fleet snapshot.
      const broad =
        !args.worktreeId && !Array.isArray(args.worktreeIds) && args.includeAllWorkspaces === true
      if (broad) {
        let knownScannedAt = lastPersistedScannedAtByFile.get(file)
        if (knownScannedAt === undefined) {
          const existing = await readWorkspaceCleanupScanSnapshot(snapshotDirectory)
          knownScannedAt = existing?.scannedAt
        }
        if (knownScannedAt !== undefined && knownScannedAt > filteredResult.scannedAt) {
          lastPersistedScannedAtByFile.set(file, knownScannedAt)
          prunePersistedScanTimes()
          return
        }
        // Kept rows pass the same prune tombstones, so a workspace removed mid-scan stays gone.
        const withKeptRows = await withRefusedRepoRowsKept(filteredResult, () =>
          readWorkspaceCleanupScanSnapshot(snapshotDirectory)
        )
        const persisted = excludeRowsPrunedDuringScan(file, withKeptRows)
        if (withKeptRows !== filteredResult) {
          shown = persisted
        }
        await writeSnapshot(file, persisted)
        lastPersistedScannedAtByFile.set(file, filteredResult.scannedAt)
        prunePersistedScanTimes()
        scanSnapshotPruner.clearSuperseded(file, result.scannedAt, undefined)
        return
      }
      if (filteredResult.candidates.length === 0) {
        return
      }
      const existing = await readWorkspaceCleanupScanSnapshot(snapshotDirectory)
      // A focused scan cannot establish a fleet-wide baseline.
      if (!existing) {
        return
      }
      await writeSnapshot(file, patchCandidates(existing, filteredResult.candidates))
      scanSnapshotPruner.clearSuperseded(file, result.scannedAt, supersededPruneKeys(result))
    })
  } catch (error) {
    console.warn('[workspace-cleanup] failed to persist scan snapshot:', error)
  }
  return shown
}

export async function pruneWorkspaceCleanupScanSnapshot(
  snapshotDirectory: string,
  worktreeId: string,
  executionHostId?: ExecutionHostId
): Promise<void> {
  await pruneWorkspaceCleanupScanSnapshots(snapshotDirectory, [{ worktreeId, executionHostId }])
}
