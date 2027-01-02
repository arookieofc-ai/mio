import type { ExecutionHostId } from '../../../../src/shared/execution-host/execution-host'
import { normalizeRepoSourceControlAiOverrides } from '../../../../src/shared/source-control/ai/settings/source-control-ai-repo-settings'
import type { ConnectionState } from '../../transport/connection/connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { useWorktreeHostRepo } from '../../worktree/execution-hosts/use-worktree-host-repo'

/** Desktop's Source Control AI switch for this worktree: the repo's override, else the host's setting. */
export function useMobileSourceControlAiEnabled(args: {
  hostId: string
  client: RpcClient | null
  connState: ConnectionState
  worktreeId: string
  executionHost: ExecutionHostId | undefined
  hostEnabled: boolean
}): boolean {
  const repo = useWorktreeHostRepo(args)
  const repoOverride = repo && 'sourceControlAi' in repo ? repo.sourceControlAi : undefined
  return normalizeRepoSourceControlAiOverrides(repoOverride)?.enabled ?? args.hostEnabled
}
