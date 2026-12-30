import { realpath } from 'node:fs/promises'
import type { OpenIdeaProjectOwner } from '../../../../editor/openidea/openidea-project'
import { canonicalProjectPath } from '../../../../editor/openidea/openidea-project-path'
import { configuredOpenIdeaServer } from '../../../../editor/openidea/openidea-server'
import { requireLocalRuntimeFileRoute } from '../../../files/file-target'
import {
  joinWorktreeRelativePath,
  normalizeRuntimeRelativePath
} from '../../../files/paths/runtime-relative-paths'
import { rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
import { denyRpcMethodFmioller, OWNER_RPC_CALLER_SCOPE } from '../../callers/rpc-caller-scope'
import type { RpcContext } from '../../core'

export async function resolveEditorFile(
  ctx: RpcContext,
  params: { worktree: string; relativePath: string },
  availability: 'existing' | 'closing' | 'ticket' = 'existing'
) {
  const binary = await configuredOpenIdeaServer()
  if (!binary) {
    throw new Error('OpenIDEA server is not configured')
  }
  const owner = await resolveOpenIdeaWorkspace(ctx, params.worktree)
  const { root } = owner
  const path = joinWorktreeRelativePath(
    root,
    normalizeRuntimeRelativePath(params.relativePath, root)
  )
  const file =
    availability === 'closing'
      ? path
      : await canonicalProjectPath(root, path).catch((error: NodeJS.ErrnoException) => {
          if (availability === 'ticket' && error.code === 'ENOENT') {
            // The ticket remains bound to the original lease even when it moves the anchor file.
            return path
          }
          throw error
        })
  return { binary, owner, file }
}

export async function resolveOpenIdeaWorkspace(
  ctx: RpcContext,
  worktree: string
): Promise<OpenIdeaProjectOwner> {
  if (!ctx.caller) {
    throw new Error('IDE workspace owner unavailable')
  }
  const target = await ctx.runtime.resolveRuntimeFileTarget(worktree)
  requireLocalRuntimeFileRoute(target)
  return {
    caller: rpcCallerOperationKey(ctx.caller),
    worktreeId: target.worktree.id,
    root: await realpath(target.worktree.path),
    inheritTrust:
      target.isRegisteredWorkspace === true &&
      !ctx.plugin &&
      denyRpcMethodFmioller(
        ctx.callerScope ?? OWNER_RPC_CALLER_SCOPE,
        'editor.trustRunProject',
        'host-admin'
      ) === null
  }
}
