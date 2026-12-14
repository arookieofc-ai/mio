import { prefixRpcMethodGroup, type LazyRpcMethodGroup } from '../lazy-rpc-method-group'

export const LAZY_WORKSPACE_CLEANUP_RPC_METHOD_GROUPS: readonly LazyRpcMethodGroup[] = [
  prefixRpcMethodGroup(
    ['workspaceCleanup.'],
    async () => {
      const [{ WORKSPACE_CLEANUP_RUNNER_METHODS }, { WORKSPACE_CLEANUP_SCAN_METHODS }] =
        await Promise.all([
          import('./workspaces/workspace-cleanup-runner-methods'),
          import('./workspaces/workspace-cleanup-scan-method')
        ])
      return [...WORKSPACE_CLEANUP_RUNNER_METHODS, ...WORKSPACE_CLEANUP_SCAN_METHODS]
    },
    { streamingNames: ['workspaceCleanup.scanStream'] }
  )
]
