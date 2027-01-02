import * as z from 'zod'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { sessionWriteUnreadReplySchema } from '../../transport/rpc/rpc-uninterpreted-reply-schemas'

// Refusals carry the host's message (e.g. "already exists"), which the sheets show and Duplicate retries on.
export const explorerFileCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'files.explorer-create-file',
  method: 'files.createFile',
  read: rpcResultVariant('explorer-file-created', sessionWriteUnreadReplySchema)
})

export const explorerFolderCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'files.explorer-create-folder',
  method: 'files.createDir',
  read: rpcResultVariant('explorer-folder-created', sessionWriteUnreadReplySchema)
})

export const explorerPathRename = deferredRpc.requireResultOrThrowMessage({
  name: 'files.explorer-rename',
  method: 'files.rename',
  read: rpcResultVariant('explorer-path-renamed', sessionWriteUnreadReplySchema)
})

export const explorerFileCopy = deferredRpc.requireResultOrThrowMessage({
  name: 'files.explorer-duplicate',
  method: 'files.copy',
  read: rpcResultVariant('explorer-file-copied', sessionWriteUnreadReplySchema)
})

export const explorerPathDelete = deferredRpc.requireResultOrThrowMessage({
  name: 'files.explorer-delete',
  method: 'files.delete',
  read: rpcResultVariant('explorer-path-deleted', sessionWriteUnreadReplySchema)
})

// Settles a write whose reply was lost: one answer per path asked, in order.
export const explorerPathsExistRead = deferredRpc.requireResultOrThrowMessage({
  name: 'files.explorer-paths-exist',
  method: 'files.pathsExist',
  read: rpcResultVariant(
    'explorer-paths-exist',
    z.array(z.looseObject({ exists: z.boolean().optional(), error: z.string().optional() }))
  )
})

// Settles a lost copy: the host writes the copy in place, so only a size equal to the source's shows it finished.
export const explorerPathStat = deferredRpc.requireResultOrThrowMessage({
  name: 'files.explorer-stat',
  method: 'files.stat',
  read: rpcResultVariant(
    'explorer-path-stat',
    z.looseObject({ size: z.number().int().nonnegative() })
  )
})
