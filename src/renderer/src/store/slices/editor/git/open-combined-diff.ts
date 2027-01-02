import { editorPlacementIntent } from '../tabs/editor-placement-intent'
import {
  buildEditorActiveResult,
  resolveEditorOpenTargetGroupId
} from '../tabs/editor-open-target-group'
import type { EditorGet, EditorSet } from '../types/editor-set-get'
import type { EditorSlice } from '../types/editor-slice'
import type { EditorOpenTargetOptions, OpenFile } from '../types/open-file'
import { editorOpenOwner, qualifyEditorContentId } from './editor-open-owner'
import { toBranchCompareSnapshot, toCommitCompareSnapshot } from './git-status-reconciliation'
import { openWorkspaceEditorItem } from '../tabs/workspace-editor-item'
import type { GitBranchCompareSummary } from '../../../../../../shared/git/diff/git-diff-compare-types'

function hasCombinableBranchCompare(
  summary: GitBranchCompareSummary | null | undefined
): summary is GitBranchCompareSummary {
  return Boolean(
    summary?.status === 'ready' && summary.baseOid && summary.headOid && summary.mergeBase
  )
}

/** The Changes tab id openAllDiffs uses for this worktree's copy. */
export function combinedUncommittedDiffId(
  worktreeId: string,
  contentOwner: ReturnType<typeof editorOpenOwner>,
  areaFilter?: string,
  uncommittedOnly = false
): string {
  // Own id so an Uncommitted tab never turns an open All Changes tab uncommitted-only.
  const baseId = areaFilter
    ? `${worktreeId}::all-diffs::uncommitted::${areaFilter}`
    : uncommittedOnly
      ? `${worktreeId}::all-diffs::uncommitted-only`
      : `${worktreeId}::all-diffs::uncommitted`
  return qualifyEditorContentId(
    baseId,
    contentOwner.runtimeEnvironmentId,
    contentOwner.operationProvenance?.generation.route.executionHostId ?? undefined
  )
}

type CombinedSnapshot = Pick<
  OpenFile,
  | 'branchCompare'
  | 'branchEntriesSnapshot'
  | 'commitCompare'
  | 'commitEntriesSnapshot'
  | 'uncommittedEntriesSnapshot'
  | 'combinedAlternate'
  | 'combinedAreaFilter'
  | 'skippedConflicts'
  | 'conflictReview'
  | 'conflict'
> &
  ReturnType<typeof editorOpenOwner> & {
    diffSource: Extract<OpenFile['diffSource'], `combined-${string}`>
  }

export function createOpenCombinedDiff(
  set: EditorSet,
  get: EditorGet
): Pick<EditorSlice, 'openAllDiffs' | 'openBranchAllDiffs' | 'openCommitAllDiffs'> {
  function openCombinedDiff(
    worktreeId: string,
    worktreePath: string,
    id: string,
    label: string,
    options: EditorOpenTargetOptions | undefined,
    readSnapshot: (state: ReturnType<EditorGet>) => CombinedSnapshot
  ): void {
    const placementId = options?.placementWorkspaceId ?? worktreeId
    const intent = editorPlacementIntent(get, placementId)
    const groupId = resolveEditorOpenTargetGroupId(get(), placementId, options?.targetGroupId)
    set((state) => {
      const { diffSource, ...snapshot } = readSnapshot(state)
      intent.register(id)
      if (state.openFiles.some((file) => file.id === id)) {
        // Only a commit can acquire a new label. Only the live view can switch scope.
        const updates =
          diffSource === 'combined-commit'
            ? { relativePath: label, ...snapshot }
            : diffSource === 'combined-branch'
              ? snapshot
              : { diffSource, ...snapshot }
        return {
          openFiles: state.openFiles.map((file) =>
            file.id === id ? { ...file, ...updates } : file
          ),
          ...buildEditorActiveResult(state, placementId, id)
        }
      }
      const file: OpenFile = {
        id,
        filePath: worktreePath,
        relativePath: label,
        worktreeId,
        language: 'plaintext',
        isDirty: false,
        mode: 'diff',
        diffSource,
        ...snapshot
      }
      return {
        openFiles: [...state.openFiles, file],
        ...buildEditorActiveResult(state, placementId, id)
      }
    })
    intent.finish(() =>
      openWorkspaceEditorItem(get(), id, placementId, label, 'diff', false, groupId)
    )
  }

  return {
    openAllDiffs: (worktreeId, worktreePath, alternate, areaFilter, entriesSnapshot, options) => {
      if (
        options?.wholeScope &&
        get().gitBranchCompareSummaryByWorktree[worktreeId]?.status === 'loading'
      ) {
        return
      }
      const contentOwner = editorOpenOwner(get(), worktreeId, options)
      // Decided from the same synchronous state the tab is built from, so a whole-scope open
      // never titles an uncommitted-only tab "All Changes".
      const uncommittedOnly =
        options?.uncommittedOnly === true ||
        (options?.wholeScope === true &&
          !hasCombinableBranchCompare(get().gitBranchCompareSummaryByWorktree[worktreeId]))
      const id = combinedUncommittedDiffId(worktreeId, contentOwner, areaFilter, uncommittedOnly)
      const label = areaFilter
        ? ({ staged: 'Staged Changes', unstaged: 'Changes', untracked: 'Untracked Files' }[
            areaFilter
          ] ?? 'All Changes')
        : uncommittedOnly
          ? 'Uncommitted Changes'
          : 'All Changes'
      openCombinedDiff(worktreeId, worktreePath, id, label, options, (s) => {
        const branchSummary = s.gitBranchCompareSummaryByWorktree[worktreeId]
        const branchCompare =
          !areaFilter && !uncommittedOnly && hasCombinableBranchCompare(branchSummary)
            ? toBranchCompareSnapshot(branchSummary)
            : undefined
        const branchEntriesSnapshot = branchCompare
          ? (s.gitBranchChangesByWorktree[worktreeId] ?? [])
          : undefined
        const relevantEntries =
          entriesSnapshot ??
          (s.gitStatusByWorktree[worktreeId] ?? []).filter((entry) => {
            return areaFilter === undefined || entry.area === areaFilter
          })
        const skippedConflicts = relevantEntries
          .filter((entry) => entry.conflictStatus === 'unresolved' && entry.conflictKind)
          .map((entry) => ({ path: entry.path, conflictKind: entry.conflictKind! }))
        // Why: snapshot entries at open time so a later commit can't yank them and force a rebuild that loses loaded content + scroll position.
        const uncommittedEntriesSnapshot = relevantEntries

        return {
          diffSource: branchCompare ? 'combined-all' : 'combined-uncommitted',
          branchCompare,
          branchEntriesSnapshot,
          uncommittedEntriesSnapshot,
          combinedAlternate: alternate,
          combinedAreaFilter: areaFilter,
          skippedConflicts,
          conflictReview: undefined,
          conflict: undefined,
          ...contentOwner
        }
      })
    },
    openBranchAllDiffs: (worktreeId, worktreePath, compare, alternate, options) => {
      const contentOwner = editorOpenOwner(get(), worktreeId, options)
      const branchCompare = toBranchCompareSnapshot(compare)
      const id = qualifyEditorContentId(
        `${worktreeId}::all-diffs::branch::${compare.baseRef}::${branchCompare.compareVersion}`,
        contentOwner.runtimeEnvironmentId,
        contentOwner.operationProvenance?.generation.route.executionHostId ?? undefined
      )
      const label = `Branch Changes (${compare.baseRef})`
      openCombinedDiff(worktreeId, worktreePath, id, label, options, (s) => {
        const branchEntriesSnapshot = s.gitBranchChangesByWorktree[worktreeId] ?? []

        return {
          diffSource: 'combined-branch',
          branchCompare,
          branchEntriesSnapshot,
          combinedAlternate: alternate,
          conflict: undefined,
          skippedConflicts: undefined,
          conflictReview: undefined,
          ...contentOwner
        }
      })
    },

    openCommitAllDiffs: (worktreeId, worktreePath, compare, entries, subject, message, options) => {
      const contentOwner = editorOpenOwner(get(), worktreeId, options)
      const commitCompare = toCommitCompareSnapshot(compare, subject, message)
      const id = qualifyEditorContentId(
        `${worktreeId}::all-diffs::commit::${commitCompare.commitOid}`,
        contentOwner.runtimeEnvironmentId,
        contentOwner.operationProvenance?.generation.route.executionHostId ?? undefined
      )
      const label = subject
        ? `Commit ${commitCompare.compareRef}: ${subject}`
        : `Commit ${commitCompare.compareRef}`
      openCombinedDiff(worktreeId, worktreePath, id, label, options, () => {
        return {
          diffSource: 'combined-commit',
          commitCompare,
          commitEntriesSnapshot: entries,
          conflict: undefined,
          skippedConflicts: undefined,
          conflictReview: undefined,
          ...contentOwner
        }
      })
    }
  }
}
