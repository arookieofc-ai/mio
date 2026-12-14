import { useAppStore } from '@/store/index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'

export type EditorFileReadRequestMatch = {
  filePath: string
  worktreeId?: string
  relativePath?: string
}

export function matchesEditorFileReadRequest(
  file: OpenFile,
  request: EditorFileReadRequestMatch
): boolean {
  return (
    file.filePath === request.filePath &&
    (request.worktreeId === undefined || file.worktreeId === request.worktreeId) &&
    (request.relativePath === undefined || file.relativePath === request.relativePath)
  )
}

export function isEditorFileReadRequestCurrent(args: {
  id: string
  generation: number
  generationByFileId: Record<string, number>
  request: EditorFileReadRequestMatch
  requestedFile: OpenFile | undefined
  requiredLive: boolean
  sameIdentity: (left: OpenFile, right: OpenFile) => boolean
  assertOperationCurrent: () => void
}): boolean {
  if (args.generationByFileId[args.id] !== args.generation) {
    return false
  }
  const live = useAppStore.getState().openFiles.find((file) => file.id === args.id)
  if ((live && !matchesEditorFileReadRequest(live, args.request)) || (args.requiredLive && !live)) {
    return false
  }
  if (args.requestedFile && live && !args.sameIdentity(args.requestedFile, live)) {
    return false
  }
  try {
    args.assertOperationCurrent()
    return true
  } catch {
    return false
  }
}
