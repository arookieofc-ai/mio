import type { ConnectionState } from '../transport/connection/connection-state'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { useWorktreeHostRepo } from '../worktree/execution-hosts/use-worktree-host-repo'

/** The workspace's project name from the host's repo list; worktree records don't carry it. */
export function useMobileSessionProjectName(args: {
  hostId: string
  client: RpcClient | null
  connState: ConnectionState
  worktreeId: string
  executionHost: string | null
}): string | null {
  return useWorktreeHostRepo(args)?.displayName?.trim() || null
}
