import { workspaceMethod } from '../method-by-permission'
import { FILE_REPLACE_WITH_UPLOAD_METHOD } from '../../../../../shared/file-write/file-bytes-write'
import {
  FileCommitUpload,
  FileReplaceWithUpload,
  FileCopy,
  FileCopyEntry,
  FileDelete,
  FileMutationOpen,
  FileRename,
  FileWrite,
  FileFormatText,
  FileWriteIfUnchanged,
  FileWriteBase64,
  FileWriteBase64Chunk
} from '../../../../../shared/rpc-contract/filesystem/files-mutation-params'

type SshMutationParams = {
  expectedExecutionHostId?: string
  expectedSshTargetId?: string
  expectedSshConnectionGeneration?: number
}

function sshMutationArguments(
  params: SshMutationParams
): [expectedGeneration?: number, expectedTargetId?: string, expectedExecutionHostId?: string] {
  if (
    params.expectedExecutionHostId === undefined &&
    params.expectedSshTargetId === undefined &&
    params.expectedSshConnectionGeneration === undefined
  ) {
    return []
  }
  return [
    params.expectedSshConnectionGeneration,
    params.expectedSshTargetId,
    params.expectedExecutionHostId
  ]
}

export const FILE_MUTATION_METHODS = [
  workspaceMethod('files.formatText', FileFormatText, async (params, { runtime }) =>
    runtime.formatFileExplorerText(
      params.worktree,
      params.relativePath,
      params.content,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.write', FileWrite, async (params, { runtime }) =>
    runtime.writeFileExplorerFile(
      params.worktree,
      params.relativePath,
      params.content,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.writeIfUnchanged', FileWriteIfUnchanged, async (params, { runtime }) =>
    runtime.writeFileExplorerFile(
      params.worktree,
      params.relativePath,
      params.content,
      params.expectedSshConnectionGeneration,
      params.expectedSshTargetId,
      params.expectedExecutionHostId,
      params.diskPrecondition
    )
  ),
  workspaceMethod('files.writeBase64', FileWriteBase64, async (params, { runtime }) =>
    runtime.writeFileExplorerFileBase64(
      params.worktree,
      params.relativePath,
      params.contentBase64,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.writeBase64Chunk', FileWriteBase64Chunk, async (params, { runtime }) =>
    runtime.writeFileExplorerFileBase64Chunk(
      params.worktree,
      params.relativePath,
      params.contentBase64,
      params.append === true,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.createFile', FileMutationOpen, async (params, { runtime }) =>
    runtime.createFileExplorerFile(
      params.worktree,
      params.relativePath,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.createDir', FileMutationOpen, async (params, { runtime }) =>
    runtime.createFileExplorerDir(
      params.worktree,
      params.relativePath,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.createDirNoClobber', FileMutationOpen, async (params, { runtime }) =>
    runtime.createFileExplorerDirNoClobber(
      params.worktree,
      params.relativePath,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.commitUpload', FileCommitUpload, async (params, { runtime }) =>
    runtime.commitFileExplorerUpload(
      params.worktree,
      params.tempRelativePath,
      params.finalRelativePath,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod(
    FILE_REPLACE_WITH_UPLOAD_METHOD,
    FileReplaceWithUpload,
    async (params, { runtime }) =>
      runtime.replaceFileExplorerFileWithUpload(
        params.worktree,
        params.tempRelativePath,
        params.finalRelativePath,
        params.bytesPrecondition,
        ...sshMutationArguments(params)
      )
  ),
  workspaceMethod('files.rename', FileRename, async (params, { runtime }) =>
    runtime.renameFileExplorerPath(
      params.worktree,
      params.oldRelativePath,
      params.newRelativePath,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.copy', FileCopy, async (params, { runtime }) =>
    runtime.copyFileExplorerPath(
      params.worktree,
      params.sourceRelativePath,
      params.destinationRelativePath,
      ...sshMutationArguments(params)
    )
  ),
  workspaceMethod('files.copyEntry', FileCopyEntry, async (params, { runtime }) =>
    runtime.copyFileExplorerPath(
      params.worktree,
      params.sourceRelativePath,
      params.destinationRelativePath,
      params.expectedSshConnectionGeneration,
      params.expectedSshTargetId,
      params.expectedExecutionHostId,
      { expectedRoot: params.expectedRoot, kind: params.sourceKind }
    )
  ),
  workspaceMethod('files.delete', FileDelete, async (params, { runtime }) =>
    runtime.deleteFileExplorerPath(
      params.worktree,
      params.relativePath,
      params.recursive,
      ...sshMutationArguments(params)
    )
  )
]
