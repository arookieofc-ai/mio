import {
  browseOpenIdeaLibraries,
  readOpenIdeaLibrarySource
} from '../../../../editor/openidea/openidea-project'
import { OpenIdeaLibraryTreeParams } from '../../../../../shared/rpc-contract/editor/openidea-library-tree'
import { configuredOpenIdeaServer } from '../../../../editor/openidea/openidea-server'
import { OpenIdeaLibrarySourceParams } from '../../../../../shared/rpc-contract/editor/openidea-library-source'
import {
  REMOTE_RPC_MAX_CONTENT_BYTES,
  remoteRpcContentBudget,
  remoteRpcResultExceedsContentBudget
} from '../../../../../shared/remote-runtime/rpc/remote-rpc-content-budget'
import { defineMethod } from '../../core'
import { resolveOpenIdeaWorkspace } from './openidea-workspace'

export const OPENIDEA_LIBRARY_SOURCE_METHODS = [
  defineMethod({
    name: 'editor.libraryTree',
    permission: 'workspace',
    params: OpenIdeaLibraryTreeParams,
    handler: async ({ worktree, operation }, ctx) => {
      const binary = await configuredOpenIdeaServer()
      if (!binary) {
        return { kind: 'unavailable' }
      }
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      return browseOpenIdeaLibraries(binary, owner, operation)
    }
  }),
  defineMethod({
    name: 'editor.librarySource',
    permission: 'workspace',
    params: OpenIdeaLibrarySourceParams,
    handler: async ({ worktree, handle }, ctx) => {
      const binary = await configuredOpenIdeaServer()
      if (!binary) {
        return { kind: 'unavailable' }
      }
      const owner = await resolveOpenIdeaWorkspace(ctx, worktree)
      const result = await readOpenIdeaLibrarySource(binary, owner, handle)
      const budget = ctx.requestId
        ? remoteRpcContentBudget(ctx.requestId)
        : REMOTE_RPC_MAX_CONTENT_BYTES
      return result.kind === 'source' &&
        remoteRpcResultExceedsContentBudget(result, budget, ['text'])
        ? { kind: 'unavailable' }
        : result
    }
  })
]
