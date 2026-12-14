import { invalidateDeletedAiVaultSessionPaths } from '../../../ai-vault/deletion/host-session-delete'
import { forgetCodexHistoryDiskUsage } from '../disk-usage/codex-history-disk-usage'
import type { RolloutHistoryMode } from './codex-rollout-history-base-header'
import {
  createCodexRolloutHistoryReferences,
  type CodexRolloutHistoryReferences
} from './codex-rollout-history-references'
import { codexRolloutHistoryCachePath } from './codex-rollout-history-references-client'
import type { RolloutHomes } from './codex-rollout-protected-roots'
import {
  createPendingThreadTracker,
  type RolloutDeleteTotals
} from './codex-rollout-reconcile-checks'
import {
  createCodexRolloutStateReconciler,
  type CodexRolloutStateReconciler,
  type CodexSessionCliDeleter
} from './codex-rollout-state-reconciliation'
import {
  deleteCodexRolloutTarget,
  type CodexRolloutDeleteContext,
  type CodexRolloutDeleteOutcome,
  type CodexRolloutWaitKey
} from './codex-rollout-delete-target'
import {
  createCodexRolloutDeleteKeptCounts,
  resolveCodexSweepReferences,
  type CodexRolloutDeleteKeptCounts,
  type RolloutTarget
} from './codex-rollout-workspace-references'
import {
  createCodexWriterLockSession,
  extractCodexLockIds,
  type CodexWriterLockSession
} from './codex-rollout-writer-lock'
import { resolveRolloutStem } from './codex-rollout-names'

export { createCodexRolloutDeleteKeptCounts, type CodexRolloutDeleteKeptCounts, type RolloutTarget }

export type DeleteResult = RolloutDeleteTotals

export type CodexRolloutDeleteOptions = {
  referenceScope?: 'workspace' | 'backfill'
  writerLocks?: CodexWriterLockSession
  reconciler?: CodexRolloutStateReconciler
  reconcileSession?: CodexSessionCliDeleter
  kept?: CodexRolloutDeleteKeptCounts
  signal?: AbortSignal
}

/** Deletes one deleted workspace's Codex rollouts per workspace/thread with zero global walk. */
export function deleteWorkspaceCodexRollouts(
  targets: readonly RolloutTarget[],
  shouldDelete: (target: RolloutTarget) => Promise<boolean>,
  listHomes: () => Promise<RolloutHomes>,
  stillAllowed: () => Promise<boolean> = async () => true,
  options: Omit<CodexRolloutDeleteOptions, 'referenceScope'> = {}
): Promise<DeleteResult> {
  return deleteCodexRolloutsPermanently(targets, shouldDelete, listHomes, undefined, stillAllowed, {
    ...options,
    referenceScope: 'workspace'
  })
}

/** Deletes Codex rollouts across owned homes (`workspace` local check or `backfill` one-shot scan). */
export async function deleteCodexRolloutsPermanently(
  targets: readonly RolloutTarget[],
  shouldDelete: (target: RolloutTarget) => Promise<boolean>,
  listHomes: () => Promise<RolloutHomes>,
  sweepReferences?: CodexRolloutHistoryReferences,
  stillAllowed: () => Promise<boolean> = async () => true,
  options: CodexRolloutDeleteOptions = {}
): Promise<DeleteResult> {
  const result: DeleteResult = { deleted: 0, failed: 0, freedBytes: 0 }
  if (targets.length === 0) {
    return result
  }
  const deletedPaths: string[] = []
  const kept = options.kept ?? createCodexRolloutDeleteKeptCounts()
  const referenceScope = options.referenceScope ?? 'backfill'
  const writerLocks = options.writerLocks ?? createCodexWriterLockSession()
  const reconciler =
    options.reconciler ??
    createCodexRolloutStateReconciler({ deleteSession: options.reconcileSession })
  const historyModes = new Map<string, RolloutHistoryMode>()
  let ownedReferences: CodexRolloutHistoryReferences | null = null

  try {
    const initialHomes: readonly string[] = await listHomes()
      .then(({ homes }) => homes)
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') {
          throw error
        }
        return []
      })
    if (initialHomes.length > 0) {
      const sweepIds = targets.flatMap((target) => extractCodexLockIds(target.filePath))
      await writerLocks.prepare(initialHomes, sweepIds, options.signal)
    }
    const resolved = await resolveCodexSweepReferences({
      referenceScope,
      targets,
      homes: initialHomes,
      historyModes,
      sweepReferences,
      isOpen: async (homes, filePath) => {
        const stem = resolveRolloutStem(homes, filePath)
        return !stem || writerLocks.isOpen(homes, stem, options.signal)
      },
      createBackfillReferences: () =>
        createCodexRolloutHistoryReferences(codexRolloutHistoryCachePath(), options.signal),
      signal: options.signal
    })
    ownedReferences = resolved.ownedReferences

    const pendingThreads = createPendingThreadTracker(targets)
    let pending = [...targets]
    const waiting = new Map<CodexRolloutWaitKey, RolloutTarget[]>()
    while (pending.length > 0) {
      const released: CodexRolloutWaitKey[] = []
      const context: CodexRolloutDeleteContext = {
        listHomes,
        shouldDelete,
        stillAllowed,
        writerLocks,
        reconciler,
        isPendingTargetThread: pendingThreads.isPending,
        references: resolved.references,
        historyModes,
        result,
        kept,
        deletedPaths,
        released,
        signal: options.signal
      }
      for (const target of pending) {
        const outcome: CodexRolloutDeleteOutcome = await deleteCodexRolloutTarget(target, context)
        if (outcome === 'done') {
          pendingThreads.markDone(target.filePath)
        } else {
          const list = waiting.get(outcome.waitOn) ?? []
          list.push(target)
          waiting.set(outcome.waitOn, list)
        }
      }
      const next = new Set<RolloutTarget>()
      for (const key of released) {
        for (const target of waiting.get(key) ?? []) {
          next.add(target)
        }
        waiting.delete(key)
      }
      pending = [...next]
    }
    for (const [key, stillWaiting] of waiting) {
      const field = key.startsWith('attached:')
        ? 'attachedChild'
        : key.startsWith('spawn:')
          ? 'spawnedChild'
          : 'forkReferenced'
      kept[field] += stillWaiting.length
    }
  } finally {
    if (ownedReferences) {
      await ownedReferences.save()
    }
    await invalidateDeletedAiVaultSessionPaths(deletedPaths)
    if (deletedPaths.length > 0) {
      forgetCodexHistoryDiskUsage()
    }
  }
  return result
}
