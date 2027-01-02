import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { workspaceFilePathsSchema } from './workspace-file-paths-reply-schema'

// Skip refusals to retain suggestions; inspect method_not_found first to fall back from search to inventory.
export const nativeChatFileSearchRead = deferredRpc.successOrSkip({
  name: 'files.search-paths-or-skip',
  method: 'files.searchPaths',
  read: rpcResultVariant('workspace-files', workspaceFilePathsSchema)
})

export const nativeChatFileInventoryRead = deferredRpc.successOrSkip({
  name: 'files.list-or-skip',
  method: 'files.list',
  read: rpcResultVariant('workspace-files', workspaceFilePathsSchema)
})
