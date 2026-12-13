import { joinGitFilePath } from '@/lib/path'
import { useAppStore } from '@/store'
import { acquireEditorFileOperation } from '@/lib/editor/file-operations/editor-file-operation-owner'
import type { OpenFile } from '@/store/slices/editor/types/open-file'

export function acquireCombinedDiffSectionOperation(file: OpenFile, sectionPath: string) {
  const operation = acquireEditorFileOperation(useAppStore.getState, file, {
    filePath: joinGitFilePath(file.filePath, sectionPath),
    worktreePath: file.filePath
  })
  return { ...operation, context: { ...operation.context, worktreePath: file.filePath } }
}
