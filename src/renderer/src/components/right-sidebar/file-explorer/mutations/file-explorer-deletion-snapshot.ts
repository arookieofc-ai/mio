import {
  deleteRuntimePath,
  writeRuntimeFile
} from '@/runtime/files/mutations/runtime-file-mutation-client'
import type {
  RuntimeFileOperationArgs,
  RuntimeReadableFileContent
} from '@/runtime/files/runtime-file-client-types'
import { dirname } from '@/lib/path'
import {
  assertFileWriteApplied,
  missingOrIdenticalPrecondition
} from '../../../../../../shared/file-write/file-write-disk-precondition'
import { commitFileExplorerOp } from './fileExplorerUndoRedo'
import type { FileExplorerOperationGuard } from '../navigation/file-explorer-operation-owner'
import type { SafeDeleteSnapshot } from './file-explorer-safe-delete'

export async function readFileDeletionSnapshot(
  readSource: () => Promise<RuntimeReadableFileContent>,
  verification: SafeDeleteSnapshot | null
): Promise<string | undefined> {
  const file = await readSource().catch((error: unknown) => {
    if (verification) {
      throw error
    }
    // Unreadable snapshots cannot safely support undo.
    return null
  })
  if (file) {
    verification?.assertSourceMatches(file)
  }
  // U+FFFD may stand for bytes the decode replaced, so writing it back could damage the file.
  return file && !file.isBinary && !file.content.includes('\uFFFD') ? file.content : undefined
}

export function rememberDeletedFile({
  path,
  content,
  context,
  guard,
  permanent,
  refreshDir
}: {
  path: string
  content: string
  context: RuntimeFileOperationArgs
  guard: FileExplorerOperationGuard
  permanent: boolean
  refreshDir: (path: string) => Promise<void>
}): void {
  const parentDir = dirname(path)
  function currentContext() {
    const route = guard.assertCurrent()
    return { ...context, target: route.target, connectionId: route.connectionId }
  }
  commitFileExplorerOp({
    undo: async () => {
      // Undo must not overwrite a path recreated since deletion.
      assertFileWriteApplied(
        await writeRuntimeFile(
          currentContext(),
          path,
          content,
          undefined,
          missingOrIdenticalPrecondition(content)
        )
      )
      await refreshDir(parentDir)
    },
    redo: async () => {
      await deleteRuntimePath(currentContext(), path, false, { permanent })
      await refreshDir(parentDir)
    }
  })
}
