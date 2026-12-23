import { mkdir, readFile, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { runKeyedSerializedOperation } from '../../../../shared/concurrency/keyed-serialized-operations'
import { writeFileAtomicallyAsync } from '../../../filesystem/atomic-file-publication-async'
import {
  CODEX_SESSION_BACKFILL_MARKER_VERSION,
  parseCodexSessionBackfillMarkerRecord
} from './codex-session-backfill-marker-record'
import {
  mergeCodexSessionBackfillDates,
  subtractCodexSessionBackfillDates
} from './codex-session-backfill-scan-dates'
import type {
  CodexSessionBackfillDate,
  CodexSessionBackfillMarkerRecord,
  CodexSessionBackfillScanProgress,
  CodexSessionBackfillSummary
} from './codex-session-backfill-types'

let markerInvalidationGeneration = 0
const markerOperationQueues = new Map<string, Promise<void>>()

export type CodexSessionBackfillBaseline = {
  hasBaseline: boolean
  scanFrom?: CodexSessionBackfillDate
  scanCursor?: readonly string[]
  scanCursorFrom?: CodexSessionBackfillDate
  scanCheckpoint?: CodexSessionBackfillDate
  compressedRolloutWalkOwed: boolean
  needsScan: boolean
  /** Legacy pending dates remain inclusive lower bounds. */
  pendingScanDates: readonly CodexSessionBackfillDate[]
}

export function captureCodexSessionBackfillMarkerGeneration(): number {
  return markerInvalidationGeneration
}

/** Certified history may still need bounded scans for pending dates. */
export function readCodexSessionBackfillBaseline(
  markerPath: string,
  systemSessionsRoot: string
): Promise<CodexSessionBackfillBaseline | null> {
  return runMarkerOperation(markerPath, () => readBaselineRecord(markerPath, systemSessionsRoot))
}

export function hasCompletedCodexSessionBackfillMarker(
  markerPath: string,
  systemSessionsRoot: string
): Promise<boolean> {
  return runMarkerOperation(markerPath, async () => {
    const baseline = await readBaselineRecord(markerPath, systemSessionsRoot)
    return baseline?.hasBaseline === true
  })
}

export function writeCodexSessionBackfillMarker(
  markerPath: string,
  systemSessionsRoot: string,
  summary: CodexSessionBackfillSummary,
  expectedGeneration: number,
  options: {
    /** Full coverage requires reaching the end of an unrestricted history traversal. */
    coverage: 'full' | 'bounded'
    coveredScanDates: readonly CodexSessionBackfillDate[]
    progress: CodexSessionBackfillScanProgress
    resumed: boolean
    scanFrom?: CodexSessionBackfillDate
    /** Live panes can still write into these dates, so keep them pending. */
    retainPendingScanDates?: boolean
  }
): Promise<void> {
  const generation = markerInvalidationGeneration
  return runMarkerOperation(markerPath, async () => {
    const record = await readMarkerRecord(markerPath)
    const current = record && matchesTargetRoot(record, systemSessionsRoot) ? record : null
    const fullCoverage = options.coverage === 'full' || current?.hasBaseline === true
    // A racing launch can write behind the walk; preserve its pending dates.
    const generationCurrent = expectedGeneration === generation
    const replayFullScan =
      generationCurrent && options.coverage === 'full' && current?.fullScanReplayRequired === true
    const clearCovered =
      generationCurrent && !options.progress.truncated && options.retainPendingScanDates !== true
    const currentPendingScanDates = current?.pendingScanDates ?? []
    const coveredScanDates =
      options.coverage === 'full' ? currentPendingScanDates : options.coveredScanDates
    const pendingScanDates = clearCovered
      ? subtractCodexSessionBackfillDates(currentPendingScanDates, coveredScanDates)
      : mergeCodexSessionBackfillDates(currentPendingScanDates, options.coveredScanDates)
    await writeMarkerRecord(markerPath, {
      ...current?.raw,
      version: CODEX_SESSION_BACKFILL_MARKER_VERSION,
      systemSessionsRoot,
      // Records the retained full-history baseline, including after a bounded pass.
      coverage: fullCoverage ? 'full' : 'bounded',
      completedAt: Date.now(),
      launchActive: !clearCovered || options.resumed || replayFullScan,
      scanFrom:
        generationCurrent && !options.progress.truncated
          ? options.resumed
            ? current?.scanCheckpoint
            : (options.progress.recentDates.at(-1) ?? current?.scanFrom)
          : current?.scanFrom,
      scanCheckpoint: generationCurrent
        ? options.progress.truncated
          ? (current?.scanCheckpoint ?? options.progress.recentDates.at(-1))
          : undefined
        : current?.scanCheckpoint,
      scanCursor: generationCurrent ? options.progress.cursor : current?.scanCursor,
      scanCursorFrom: generationCurrent
        ? options.progress.truncated
          ? options.scanFrom
          : undefined
        : current?.scanCursorFrom,
      fullScanReplayRequired:
        generationCurrent && options.coverage === 'full' ? false : current?.fullScanReplayRequired,
      // Only a walk over all dates that reached the end visits every `.jsonl.zst` legacy walks skipped.
      compressedRolloutWalkOwed:
        current?.compressedRolloutWalkOwed === true &&
        !(generationCurrent && !options.progress.truncated && !options.scanFrom),
      // Empty bounded scans must not erase the count from the full-history baseline.
      baselineScannedFiles:
        options.coverage === 'full' ? summary.scannedFiles : current?.baselineScannedFiles,
      summary,
      // Clear full-scan demand only if no launch overtook the full walk.
      ...describePendingScanDates(
        pendingScanDates,
        current?.needsFullScan === true &&
          !(generationCurrent && options.coverage === 'full' && !replayFullScan)
      )
    })
  })
}

/** Retain the full-history baseline while adding dates; returns whether a full scan is owed. */
export function markCodexSessionBackfillMarkerPending(
  markerPath: string,
  systemSessionsRoot: string,
  scanDates: readonly CodexSessionBackfillDate[] = []
): Promise<boolean> {
  // Prevent older in-flight passes from clearing these dates.
  markerInvalidationGeneration += 1
  return runMarkerOperation(markerPath, async () => {
    const record = await readMarkerRecord(markerPath)
    if (record && !matchesTargetRoot(record, systemSessionsRoot)) {
      return true
    }
    const pendingScanDates = mergeCodexSessionBackfillDates(record?.pendingScanDates, scanDates)
    const pending = describePendingScanDates(pendingScanDates, record?.needsFullScan === true)
    if (pendingScanDates.length === record?.pendingScanDates.length && record.launchActive) {
      return record.needsFullScan
    }
    try {
      await writeMarkerRecord(markerPath, {
        version: CODEX_SESSION_BACKFILL_MARKER_VERSION,
        systemSessionsRoot,
        coverage: 'bounded',
        // Preserve existing version/coverage, including v3's implicit full baseline.
        ...record?.raw,
        launchActive: true,
        ...pending
      })
    } catch (error) {
      console.warn('[codex-session-backfill] Failed to record pending scan dates:', error)
      try {
        // Force a full rescan rather than lose an unrecorded launch date.
        await rm(markerPath, { force: true })
      } catch (fallbackError) {
        throw new AggregateError(
          [error, fallbackError],
          'Failed to record pending Codex session backfill scan dates'
        )
      }
      return true
    }
    return pending.needsFullScan
  })
}

/** Owe a full walk for launches whose rollout dates could not be recorded. */
export function markCodexSessionBackfillMarkerNeedsFullScan(
  markerPath: string,
  newFullScanRequest = false
): Promise<void> {
  // Prevent older in-flight passes from clearing this demand.
  markerInvalidationGeneration += 1
  return runMarkerOperation(markerPath, async () => {
    const record = await readMarkerRecord(markerPath)
    // No marker already means no baseline, so the next pass walks everything.
    if (!record) {
      return
    }
    if (record.needsFullScan && (!newFullScanRequest || record.fullScanReplayRequired)) {
      return
    }
    try {
      await writeMarkerRecord(markerPath, {
        ...record.raw,
        pendingScanDates: [],
        needsFullScan: true,
        // New demand replays the prefix after the owed tail, preserving tail progress.
        fullScanReplayRequired: record.needsFullScan && newFullScanRequest,
        scanCursor: record.needsFullScan ? record.scanCursor : undefined,
        scanCursorFrom: record.needsFullScan ? record.scanCursorFrom : undefined,
        scanCheckpoint: record.needsFullScan ? record.scanCheckpoint : undefined
      })
    } catch (error) {
      console.warn('[codex-session-backfill] Failed to record full-scan demand:', error)
      await rm(markerPath, { force: true })
    }
  })
}

async function readBaselineRecord(
  markerPath: string,
  systemSessionsRoot: string
): Promise<CodexSessionBackfillBaseline | null> {
  const record = await readMarkerRecord(markerPath)
  if (!record || !matchesTargetRoot(record, systemSessionsRoot)) {
    return null
  }
  // Previously empty sources may gain sessions and need another async scan.
  if (record.baselineScannedFiles === 0 && !record.scanCursor && !record.launchActive) {
    return null
  }
  return {
    hasBaseline: record.hasBaseline && !record.needsFullScan,
    pendingScanDates: record.pendingScanDates,
    scanFrom: record.scanFrom,
    scanCursor: record.scanCursor,
    scanCursorFrom: record.scanCursorFrom,
    scanCheckpoint: record.scanCheckpoint,
    compressedRolloutWalkOwed: record.compressedRolloutWalkOwed,
    needsScan:
      record.needsFullScan ||
      record.compressedRolloutWalkOwed ||
      record.launchActive ||
      record.pendingScanDates.length > 0 ||
      !!record.scanCursor
  }
}

function runMarkerOperation<T>(markerPath: string, operation: () => Promise<T>): Promise<T> {
  return runKeyedSerializedOperation(
    markerOperationQueues,
    normalizeRuntimePathForComparison(markerPath),
    operation
  )
}

async function readMarkerRecord(
  markerPath: string
): Promise<CodexSessionBackfillMarkerRecord | null> {
  try {
    return parseCodexSessionBackfillMarkerRecord(await readFile(markerPath, 'utf-8'))
  } catch {
    return null
  }
}

// Target changes require recertification; normalize Windows aliases of the same directory.
function matchesTargetRoot(
  record: CodexSessionBackfillMarkerRecord,
  systemSessionsRoot: string
): boolean {
  return (
    normalizeRuntimePathForComparison(record.systemSessionsRoot) ===
    normalizeRuntimePathForComparison(systemSessionsRoot)
  )
}

// Preserve legacy full-scan demand while compacting pending dates to their inclusive floor.
function describePendingScanDates(
  pendingScanDates: readonly CodexSessionBackfillDate[],
  stillOwesFullScan: boolean
): { pendingScanDates: readonly CodexSessionBackfillDate[]; needsFullScan: boolean } {
  return { pendingScanDates: pendingScanDates.slice(0, 1), needsFullScan: stillOwesFullScan }
}

async function writeMarkerRecord(
  markerPath: string,
  record: Record<string, unknown>
): Promise<void> {
  await mkdir(dirname(markerPath), { recursive: true })
  await writeFileAtomicallyAsync(markerPath, `${JSON.stringify(record, null, 2)}\n`)
}
