import type { RpcMethodName } from '../../../../../shared/rpc-contract/rpc-params-catalog.generated'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'

type LocalWorktree = { worktreePath: string; connectionId: string | undefined }

/** Requests with the same operation fields on both transports. Only the owner selector differs. */
export function requestWorktreeGit<Params extends object, Result>(
  context: RuntimeGitContext,
  method: Extract<RpcMethodName, `git.${string}`>,
  params: Params,
  local: (args: LocalWorktree & Params) => Promise<Result>,
  options: Parameters<typeof callRuntimeRpc>[3] = { timeoutMs: 15_000 }
): Promise<Result> {
  const { target, worktreeId } = context
  if (target.kind === 'local' || !worktreeId) {
    const { beforeSend } = options
    beforeSend?.()
    return local({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      ...params
    })
  }
  return callRuntimeRpc<Result>(
    target,
    method,
    { worktree: toRuntimeWorktreeSelector(worktreeId), ...params },
    options
  )
}
