import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveMioManagedCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { codexPhysicalRolloutId } from '../../../native-chat/transcript-history/codex/codex-rollout-history-source'
import type { RolloutHistoryMode } from './codex-rollout-history-base-header'
import type { CodexRolloutHistoryReferences } from './codex-rollout-history-references'
import { legacyCopyAsideNames } from './codex-rollout-legacy-copy-names'
import { codexRolloutThreadId, resolveRolloutStem, rolloutNames } from './codex-rollout-names'
import {
  checkFoundRolloutNamesEligible,
  readName,
  readNames,
  removeRolloutCopyMarker,
  unlinkVerifiedRolloutNames,
  type NameState
} from './codex-rollout-name-states'
import { holdCodexRolloutForDeletion } from '../rollouts/codex-rollout-deletion-guard'
import { resolveProtectedRoots, type RolloutHomes } from './codex-rollout-protected-roots'
import type { TrackedChildFile, RolloutDeleteTotals } from './codex-rollout-reconcile-checks'
import { applyCodexRolloutReconciliationOutcome } from './codex-rollout-reconcile-delete-outcome'
import type { CodexRolloutStateReconciler } from './codex-rollout-state-reconciliation'
import type {
  CodexRolloutDeleteKeptCounts,
  RolloutTarget
} from './codex-rollout-workspace-references'
import type { CodexWriterLockSession } from './codex-rollout-writer-lock'

export type CodexRolloutWaitKey = `rollout:${string}` | `attached:${string}` | `spawn:${string}`
export type CodexRolloutDeleteOutcome = 'done' | { waitOn: CodexRolloutWaitKey }

export type CodexRolloutDeleteContext = {
  listHomes: () => Promise<RolloutHomes>
  shouldDelete: (target: RolloutTarget) => Promise<boolean>
  stillAllowed: () => Promise<boolean>
  writerLocks: CodexWriterLockSession
  reconciler: CodexRolloutStateReconciler
  isPendingTargetThread: (threadId: string) => boolean
  references: CodexRolloutHistoryReferences | null
  historyModes: ReadonlyMap<string, RolloutHistoryMode>
  result: RolloutDeleteTotals
  kept: CodexRolloutDeleteKeptCounts
  deletedPaths: string[]
  released: CodexRolloutWaitKey[]
  signal?: AbortSignal
}

type FreedFile = { content: string | null; size: number; nlink: bigint }

function freedBytesOfRemovedFiles(files: readonly FreedFile[]): number {
  const linksByContent = new Map<string, { size: number; nlink: bigint; removed: number }>()
  for (const file of files) {
    if (file.content === null) {
      continue
    }
    const tally = linksByContent.get(file.content) ?? {
      size: file.size,
      nlink: file.nlink,
      removed: 0
    }
    tally.removed += 1
    linksByContent.set(file.content, tally)
  }
  let bytes = 0
  for (const { size, nlink, removed } of linksByContent.values()) {
    if (BigInt(removed) >= nlink) {
      bytes += size
    }
  }
  return bytes
}

export async function deleteCodexRolloutTarget(
  target: RolloutTarget,
  ctx: CodexRolloutDeleteContext
): Promise<CodexRolloutDeleteOutcome> {
  const release = await holdCodexRolloutForDeletion(target.filePath)
  try {
    const listed = await ctx.listHomes()
    const { homes } = listed
    const stem = resolveRolloutStem(homes, target.filePath)
    if (!stem) {
      ctx.kept.invalidStem += 1
      ctx.result.failed += 1
      return 'done'
    }
    if (await ctx.writerLocks.isOpen(homes, stem, ctx.signal)) {
      ctx.kept.openInCodex += 1
      return 'done'
    }
    const names = [
      ...rolloutNames(homes, stem),
      ...legacyCopyAsideNames(resolveMioManagedCodexHomePath(), stem)
    ]
    const protectedRoots = await resolveProtectedRoots(listed, stem)
    const rolloutId = codexPhysicalRolloutId(stem)
    const threadId = codexRolloutThreadId(stem)
    if (!rolloutId) {
      ctx.kept.invalidStem += 1
      return 'done'
    }
    if (ctx.references && ctx.historyModes.get(rolloutId) !== 'legacy') {
      if (!(await ctx.references.scan(homes))) {
        const reasons = (await ctx.references.getIncompleteReasons?.()) ?? []
        if (reasons.includes('emptyPlainWithCompressedSibling')) {
          ctx.kept.emptyPlainWithCompressedSibling += 1
        }
        if (reasons.includes('archiveRestoredDuringScan')) {
          ctx.kept.archiveRestoredDuringScan += 1
        }
        if (reasons.length === 0 || reasons.includes('readError')) {
          ctx.kept.forkIndexIncomplete += 1
        }
        return 'done'
      }
      if (threadId && (await ctx.references.hasAttachedChild(threadId))) {
        return { waitOn: `attached:${threadId}` }
      }
      if (await ctx.references.isReferenced(rolloutId)) {
        return { waitOn: `rollout:${rolloutId}` }
      }
    }
    const found = await readNames(names)
    const eligibility = await checkFoundRolloutNamesEligible(found, (filePath) =>
      ctx.shouldDelete({ agent: 'codex', filePath })
    )
    if (eligibility !== 'eligible') {
      if (eligibility === 'ineligible') {
        ctx.kept.ineligible += 1
      } else if (found.length > 0) {
        ctx.kept.unreadable += 1
      }
      return 'done'
    }
    const versions = new Map(found.map((state) => [state.path, state.version]))
    const current = await readNames(names)
    if (
      current.length !== found.length ||
      current.some((state) => versions.get(state.path) !== state.version)
    ) {
      ctx.kept.changedMidCheck += 1
      return 'done'
    }
    if (!(await ctx.stillAllowed())) {
      ctx.kept.stillAllowedFalse += 1
      return 'done'
    }
    const { references } = ctx
    const reconciliation = await ctx.reconciler.reconcileBeforeUnlink({
      found,
      rolloutId,
      threadId,
      protectedRoots,
      isPendingTargetThread: ctx.isPendingTargetThread,
      shouldDeletePath: (filePath) => ctx.shouldDelete({ agent: 'codex', filePath }),
      prepareChildren: (threadIds) => ctx.writerLocks.prepare(homes, threadIds, ctx.signal),
      isChildOpen: (childThreadId) => ctx.writerLocks.isOpen(homes, childThreadId, ctx.signal),
      ...(references
        ? {
            isChildReferenced: async (child: { id: string; rolloutPath: string | null }) => {
              if (!child.rolloutPath) {
                return true
              }
              const childRolloutId = codexPhysicalRolloutId(child.rolloutPath)
              return (
                Boolean(childRolloutId && (await references.isReferenced(childRolloutId))) ||
                (await references.hasAttachedChild(child.id))
              )
            }
          }
        : {}),
      isOpen: () => ctx.writerLocks.isOpen(homes, stem, ctx.signal),
      signal: ctx.signal
    })
    const reconciled = applyCodexRolloutReconciliationOutcome({
      reconciliation,
      result: ctx.result,
      kept: ctx.kept
    })
    if (reconciled !== 'continue') {
      return reconciled
    }
    let cliDeleted = false
    const removedByCli: NameState[] = []
    const trackedRemovedByCli: TrackedChildFile[] = []
    if (reconciliation.outcome === 'reconciled') {
      const remaining = await Promise.all(found.map((state) => readName(state.name)))
      removedByCli.push(...found.filter((_, index) => remaining[index] === null))
      if (removedByCli.length > 0) {
        cliDeleted = true
        removedByCli.forEach((state) => ctx.deletedPaths.push(state.path))
      }
      for (const file of reconciliation.trackedChildren ?? []) {
        if ((await lstat(file.path).catch(() => null)) === null) {
          trackedRemovedByCli.push(file)
          ctx.deletedPaths.push(file.path)
        }
      }
    }
    const removed: NameState[] = []
    let outcome: 'ok' | 'changed' | 'open' | 'protected' = 'ok'
    try {
      const unlinked = await unlinkVerifiedRolloutNames({
        found,
        versions,
        protectedRoots,
        isOpen: () => ctx.writerLocks.isOpen(homes, stem, ctx.signal),
        onRemoved: (state) => {
          removed.push(state)
          ctx.deletedPaths.push(state.path)
        }
      })
      outcome = unlinked.outcome
    } finally {
      ctx.result.freedBytes += freedBytesOfRemovedFiles([
        ...removedByCli,
        ...trackedRemovedByCli,
        ...removed
      ])
    }
    if (outcome === 'changed' || outcome === 'open') {
      ctx.kept[outcome === 'changed' ? 'changedMidCheck' : 'openInCodex'] += 1
      return 'done'
    }
    if (removed.length === 0) {
      if (outcome === 'protected') {
        ctx.kept.protectedRoot += 1
      }
      if (cliDeleted) {
        ctx.result.deleted += 1
        if (ctx.references && (await readNames(names)).length === 0) {
          const { base, attachedParent } = await ctx.references.forget(rolloutId, threadId)
          if (base) {
            ctx.released.push(`rollout:${base}`)
          }
          if (attachedParent) {
            ctx.released.push(`attached:${attachedParent}`)
          }
        }
        if (rolloutId === threadId) {
          ctx.released.push(`spawn:${threadId}`)
        }
        await removeRolloutCopyMarker(
          join(resolveMioManagedCodexHomePath(), '.mio-session-copies', `${stem}.json`),
          protectedRoots
        ).catch(() => undefined)
      }
      return 'done'
    }
    ctx.result.deleted += 1
    if (ctx.references && (await readNames(names)).length === 0) {
      const { base, attachedParent } = await ctx.references.forget(rolloutId, threadId)
      if (base) {
        ctx.released.push(`rollout:${base}`)
      }
      if (attachedParent) {
        ctx.released.push(`attached:${attachedParent}`)
      }
    }
    if (rolloutId === threadId) {
      ctx.released.push(`spawn:${threadId}`)
    }
    await removeRolloutCopyMarker(
      join(resolveMioManagedCodexHomePath(), '.mio-session-copies', `${stem}.json`),
      protectedRoots
    ).catch(() => undefined)
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error
    }
    console.warn('[workspace-cleanup] Failed to delete Codex rollout:', target.filePath, error)
    ctx.result.failed += 1
  } finally {
    release()
  }
  return 'done'
}
