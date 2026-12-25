import { realpath } from 'node:fs/promises'
import { canonicalProjectPath } from '../../../../editor/openidea/openidea-project-path'
import { configuredOpenIdeaServer } from '../../../../editor/openidea/openidea-server'
import { normalizeRuntimePathForComparison } from '../../../../../shared/file-access/cross-platform-path'
import { requireLocalRuntimeFileRoute } from '../../../files/file-target'
import {
  joinWorktreeRelativePath,
  normalizeRuntimeRelativePath
} from '../../../files/paths/runtime-relative-paths'
import { isAgentRpcCaller, rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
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

function isDesktopEditor(ctx: RpcContext) {
  return ctx.clientKind !== 'mobile' && !ctx.plugin && !isAgentRpcCaller(ctx.caller)
}

export function requireDesktopEditor(ctx: RpcContext) {
  if (!ctx.caller || !isDesktopEditor(ctx)) {
    throw new Error('A desktop editor is required')
  }
  return rpcCallerOperationKey(ctx.caller)
}

export async function resolveOpenIdeaWorkspace(
  ctx: RpcContext,
  worktree: string,
  expectedRoot?: string
) {
  if (!ctx.caller) {
    throw new Error('IDE workspace owner unavailable')
  }
  const target = await ctx.runtime.resolveRuntimeFileTarget(worktree)
  requireLocalRuntimeFileRoute(target)
  if (
    expectedRoot !== undefined &&
    normalizeRuntimePathForComparison(target.worktree.path) !==
      normalizeRuntimePathForComparison(expectedRoot)
  ) {
    throw new Error('Editor workspace changed')
  }
  return {
    caller: rpcCallerOperationKey(ctx.caller),
    worktreeId: target.worktree.id,
    ...(target.wslDistro ? { wslDistro: target.wslDistro } : {}),
    root: await realpath(target.worktree.path),
    inheritTrust:
      target.isRegisteredWorkspace === true &&
      isDesktopEditor(ctx) &&
      denyRpcMethodFmioller(
        ctx.callerScope ?? OWNER_RPC_CALLER_SCOPE,
        'editor.trustRunProject',
        'host-admin'
      ) === null
  }
}
