import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { createModuleIndex } from '../../../../shared/architecture/change-impact'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import {
  snapshotSchema,
  type ArchitectureSnapshot
} from '../../../../shared/architecture/snapshot-diff'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type ArchitectureWorkspace = {
  target: RuntimeClientTarget
  worktreeId: string
  worktreePath: string
  scanPath?: string
  excludePaths?: readonly string[]
  pairingRevision?: number
  key: string
  isFolder: boolean
  name: string
}

export function architectureScanRoot(
  workspace: Pick<ArchitectureWorkspace, 'worktreePath' | 'scanPath'>
) {
  return workspace.scanPath || workspace.worktreePath
}

export function buildArchitectureWorkspaceKey(input: {
  hostId?: string | null
  target: RuntimeClientTarget
  worktreeId: string
  instanceId?: string | null
  worktreePath: string
  scanPath: string
  pairingRevision?: number
}) {
  const { hostId, target, worktreeId, instanceId, worktreePath, scanPath, pairingRevision } = input
  const fields =
    normalizeRuntimePathForComparison(scanPath) === normalizeRuntimePathForComparison(worktreePath)
      ? [hostId, target, worktreeId, instanceId, worktreePath, pairingRevision]
      : [hostId, target, worktreeId, instanceId, worktreePath, pairingRevision, scanPath]
  return `mio.architecture.v1.${JSON.stringify(fields)}`
}

export type { ArchitectureSnapshot }
export type GraphProvider = ArchitectureSnapshot['provider']
const historySchema = lazyZodSchema(() =>
  z.looseObject({
    previous: z.array(z.unknown()).optional().catch(undefined),
    pinned: z.number().optional().catch(undefined)
  })
)

export const SNAPSHOT_LIMIT = 8
export type SnapshotHistory = {
  snapshots: ArchitectureSnapshot[]
  pinned?: number
}

export function reportBaseline({ snapshots, pinned }: SnapshotHistory) {
  return pinned === undefined
    ? snapshots[1]
    : snapshots.slice(1).find((item) => item.created === pinned)
}

export function appendSnapshot(
  history: SnapshotHistory,
  snapshot: ArchitectureSnapshot
): SnapshotHistory {
  const created = Math.max(snapshot.created, (history.snapshots[0]?.created ?? -1) + 1)
  const previous = history.snapshots.slice(0, SNAPSHOT_LIMIT - 1)
  const pinned = history.snapshots.find((item) => item.created === history.pinned)
  if (pinned && !previous.includes(pinned)) {
    previous[previous.length - 1] = pinned
  }
  return { snapshots: [{ ...snapshot, created }, ...previous], pinned: pinned?.created }
}

export function readSnapshotHistory(workspace: ArchitectureWorkspace): SnapshotHistory {
  const snapshots: ArchitectureSnapshot[] = []
  try {
    const value = localStorage.getItem(workspace.key)
    if (!value) {
      return { snapshots }
    }
    const stored = historySchema.parse(JSON.parse(value))
    const entries = [stored, ...(stored.previous ?? []).slice(0, SNAPSHOT_LIMIT - 1)]
    for (const entry of entries) {
      try {
        const snapshot = snapshotSchema.parse(entry)
        if (snapshot.created >= (snapshots.at(-1)?.created ?? Infinity)) {
          continue
        }
        createModuleIndex(snapshot.graph, architectureScanRoot(workspace))
        snapshots.push(snapshot)
      } catch {
        continue
      }
    }
    const pinned = snapshots.find((snapshot) => snapshot.created === stored.pinned)?.created
    return { snapshots, pinned }
  } catch {
    return { snapshots }
  }
}

export function saveSnapshotHistory(workspace: ArchitectureWorkspace, history: SnapshotHistory) {
  const [current, ...previous] = history.snapshots
  if (!current) {
    return false
  }
  try {
    // The current snapshot stays at the top level so a v1 cache can be read and upgraded in place.
    localStorage.setItem(
      workspace.key,
      JSON.stringify({ ...current, previous, pinned: history.pinned })
    )
    return true
  } catch {
    return false
  }
}
