import { workspaceMethod } from '../method-by-permission'
import {
  FileSaveAbort,
  FileSaveBegin,
  FileSaveChunk,
  FileSaveCommit,
  FileUploadCommit
} from '../../../../../shared/rpc-contract/filesystem/files-staged-save-params'
import {
  STAGED_FILE_SAVE_METHODS,
  STAGED_FILE_UPLOAD_METHODS
} from '../../../../../shared/file-write/staged-file-save'

// Saves belong to the socket that began them; in-process callers share one owner.
const owner = (connectionId: string | undefined) => connectionId ?? 'in-process'

export const FILE_STAGED_SAVE_METHODS = [
  workspaceMethod(
    STAGED_FILE_SAVE_METHODS.begin,
    FileSaveBegin,
    async (params, { runtime, connectionId }) =>
      runtime.stagedFileSaves.begin(owner(connectionId), params)
  ),
  workspaceMethod(
    STAGED_FILE_SAVE_METHODS.chunk,
    FileSaveChunk,
    async (params, { runtime, connectionId }) => {
      await runtime.stagedFileSaves.append(
        owner(connectionId),
        params.saveId,
        params.offset,
        Buffer.from(params.contentBase64, 'base64')
      )
      return { ok: true }
    }
  ),
  workspaceMethod(
    STAGED_FILE_SAVE_METHODS.commit,
    FileSaveCommit,
    async (params, { runtime, connectionId }) =>
      runtime.stagedFileSaves.commit(owner(connectionId), params.saveId, params.diskPrecondition)
  ),
  workspaceMethod(
    STAGED_FILE_UPLOAD_METHODS.begin,
    FileSaveBegin,
    async (params, { runtime, connectionId }) =>
      runtime.stagedFileSaves.begin(owner(connectionId), params, 'upload')
  ),
  workspaceMethod(
    STAGED_FILE_UPLOAD_METHODS.commit,
    FileUploadCommit,
    async (params, { runtime, connectionId }) => {
      await runtime.stagedFileSaves.commitUpload(owner(connectionId), params.saveId)
      return { ok: true }
    }
  ),
  workspaceMethod(
    STAGED_FILE_SAVE_METHODS.abort,
    FileSaveAbort,
    async (params, { runtime, connectionId }) => {
      await runtime.stagedFileSaves.abort(owner(connectionId), params.saveId)
      return { ok: true }
    }
  )
]
