import { realpath } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { canonicalProjectPath } from '../../../../editor/openidea/openidea-project-path'
import { configuredOpenIdeaServer } from '../../../../editor/openidea/openidea-server'
import { requireLocalRuntimeFileRoute, resolveFileExplorerPath } from '../../../files/file-target'
import { normalizeRuntimePathForComparison } from '../../../../../shared/file-access/cross-platform-path'
import { isAgentRpcCaller, rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
import type { RpcContext } from '../../core'

export async function resolveEditorFile(
  runtime: RpcContext['runtime'],
  params: { worktree: string; relativePath: string },
  availability: 'existing' | 'closing' | 'ticket' = 'existing'
) {
  const binary = await configuredOpenIdeaServer()
  if (!binary) {
    throw new Error('OpenIDEA server is not configured')
  }
  const target = await resolveFileExplorerPath(runtime, params.worktree, params.relativePath)
  requireLocalRuntimeFileRoute(target)
  const root = await realpath(target.worktree.path)
  const file =
    availability === 'closing'
      ? target.path
      : await canonicalProjectPath(root, target.path).catch((error: NodeJS.ErrnoException) => {
          if (availability === 'ticket' && error.code === 'ENOENT') {
            // The ticket remains bound to the original lease even when it moves the anchor file.
            return resolve(root, relative(target.worktree.path, target.path))
          }
          throw error
        })
  return { binary, root, file, workspace: target.worktree.id }
}

export function requireDesktopEditor(ctx: RpcContext) {
  if (!ctx.caller || ctx.clientKind === 'mobile' || ctx.plugin || isAgentRpcCaller(ctx.caller)) {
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
    root: await realpath(target.worktree.path)
  }
}
