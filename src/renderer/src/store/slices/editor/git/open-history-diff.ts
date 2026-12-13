import { editorPlacementIntent } from '../tabs/editor-placement-intent'
import {
  buildEditorActiveResult,
  resolveEditorOpenTargetGroupId
} from '../tabs/editor-open-target-group'
import type { EditorGet, EditorSet } from '../types/editor-set-get'
import type { EditorSlice } from '../types/editor-slice'
import { joinGitFilePath } from '@/lib/path'
import type { OpenFile } from '../types/open-file'
import { withDiffContentReloadRequest } from '../file-ids/editor-file-ids'
import { editorOpenOwner, qualifyEditorContentId } from './editor-open-owner'
import { toBranchCompareSnapshot, toCommitCompareSnapshot } from './git-status-reconciliation'
import { resolveEditorPreviewIntent } from '../tabs/editor-preview-tab-setting'
import {
  getReplaceablePreviewFileId,
  openWorkspaceEditorItem,
  removeEditorStateForReplacedPreview
} from '../tabs/workspace-editor-item'

type BranchDiff = EditorSlice['openBranchDiff']
type HistoryDiffFields =
  | {
      diffSource: 'branch'
      branchCompare: ReturnType<typeof toBranchCompareSnapshot>
    }
  | {
      diffSource: 'commit'
      commitCompare: ReturnType<typeof toCommitCompareSnapshot>
    }

function openHistoryDiff(
  set: EditorSet,
  get: EditorGet,
  args: {
    worktreeId: string
    worktreePath: string
    entry: Parameters<BranchDiff>[2]
    language: Parameters<BranchDiff>[4]
    options: Parameters<BranchDiff>[5]
    contentOwner: ReturnType<typeof editorOpenOwner>
    id: string
    fields: HistoryDiffFields
  }
): void {
  const { worktreeId, worktreePath, entry, language, options, contentOwner, id, fields } = args
  const placementId = options?.placementWorkspaceId ?? worktreeId
  const intent = editorPlacementIntent(get, placementId)
  const isPreview = resolveEditorPreviewIntent(get(), options?.preview)
  let editorItemTargetGroupId = options?.targetGroupId
  set((state) => {
    intent.register(id)
    const targetGroupId =
      resolveEditorOpenTargetGroupId(state, placementId, options?.targetGroupId) ?? undefined
    editorItemTargetGroupId = targetGroupId

    const existing = state.openFiles.find((file) => file.id === id)
    if (existing) {
      const reopenedDiff = withDiffContentReloadRequest({
        ...existing,
        mode: 'diff' as const,
        ...fields,
        branchOldPath: entry.oldPath,
        conflict: undefined,
        skippedConflicts: undefined,
        conflictReview: undefined,
        isPreview: isPreview ? existing.isPreview : false,
        ...contentOwner
      })
      return {
        openFiles: state.openFiles.map((file) => (file.id === id ? reopenedDiff : file)),
        ...buildEditorActiveResult(state, placementId, id)
      }
    }
    const newFile: OpenFile = {
      id,
      filePath: joinGitFilePath(worktreePath, entry.path),
      relativePath: entry.path,
      worktreeId,
      language,
      isDirty: false,
      mode: 'diff',
      ...fields,
      branchOldPath: entry.oldPath,
      conflict: undefined,
      skippedConflicts: undefined,
      conflictReview: undefined,
      isPreview: isPreview || undefined,
      ...contentOwner
    }
    if (isPreview) {
      const replaceablePreviewId = getReplaceablePreviewFileId(state, placementId, targetGroupId)
      const replaceablePreviewIndex = state.openFiles.findIndex(
        (file) => file.id === replaceablePreviewId
      )
      if (replaceablePreviewIndex !== -1) {
        return {
          openFiles: state.openFiles.map((file, index) =>
            index === replaceablePreviewIndex ? newFile : file
          ),
          ...removeEditorStateForReplacedPreview(
            state,
            state.openFiles[replaceablePreviewIndex],
            id
          ),
          ...buildEditorActiveResult(state, placementId, id)
        }
      }
    }
    return {
      openFiles: [...state.openFiles, newFile],
      ...buildEditorActiveResult(state, placementId, id)
    }
  })
  intent.finish(() =>
    openWorkspaceEditorItem(
      get(),
      id,
      placementId,
      entry.path,
      'diff',
      isPreview,
      editorItemTargetGroupId
    )
  )
}

export function createOpenHistoryDiff(
  set: EditorSet,
  get: EditorGet
): Pick<EditorSlice, 'openBranchDiff' | 'openCommitDiff'> {
  return {
    openBranchDiff: (worktreeId, worktreePath, entry, compare, language, options) => {
      const contentOwner = editorOpenOwner(get(), worktreeId, options)
      const branchCompare = toBranchCompareSnapshot(compare)
      const id = qualifyEditorContentId(
        `${worktreeId}::diff::branch::${compare.baseRef}::${branchCompare.compareVersion}::${entry.path}`,
        contentOwner.runtimeEnvironmentId,
        contentOwner.operationProvenance?.generation.route.executionHostId ?? undefined
      )
      openHistoryDiff(set, get, {
        worktreeId,
        worktreePath,
        entry,
        language,
        options,
        contentOwner,
        id,
        fields: { diffSource: 'branch', branchCompare }
      })
    },
    openCommitDiff: (worktreeId, worktreePath, entry, compare, language, options) => {
      const contentOwner = editorOpenOwner(get(), worktreeId, options)
      const commitCompare = toCommitCompareSnapshot(compare)
      const id = qualifyEditorContentId(
        `${worktreeId}::diff::commit::${commitCompare.compareVersion}::${entry.path}`,
        contentOwner.runtimeEnvironmentId,
        contentOwner.operationProvenance?.generation.route.executionHostId ?? undefined
      )
      openHistoryDiff(set, get, {
        worktreeId,
        worktreePath,
        entry,
        language,
        options,
        contentOwner,
        id,
        fields: { diffSource: 'commit', commitCompare }
      })
    }
  }
}
