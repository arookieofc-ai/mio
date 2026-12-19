import { useCallback, type RefObject } from 'react'
import { notifyManager, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { ExecutionHostId } from '../../../src/shared/execution-host/execution-host'
import {
  homeWorktreeCountsKey,
  hostServerWorkspacesQuery
} from '../host-screen/catalog/host-list-queries'
import { hostScopeKey } from '../query/host-query-key'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'

/**
 * Re-reads one desktop's agents, or a host's it relays. A write's read is fresh, not one already out: that one
 * may predate the write it must carry. The cached rows stay its delta base, so the desktop answers with only
 * what changed. Pull to refresh joins a read already out instead, so it never cancels the one a write awaits.
 */
export function useHomeAgentRefetch(
  clientsRef: RefObject<readonly { hostId: string; client: RpcClient }[]>
) {
  const queryClient = useQueryClient()
  const refetchHostQueries = useCallback(
    async (
      hostId: string,
      filters: Parameters<QueryClient['refetchQueries']>[0],
      cancelRefetch = true
    ): Promise<void> => {
      const entry = clientsRef.current.find((candidate) => candidate.hostId === hostId)
      if (entry?.client.getState() !== 'connected') {
        return
      }
      await queryClient
        .refetchQueries(filters, { cancelRefetch, throwOnError: false })
        .catch(() => undefined)
      // Resolves once observers hold the answer, so the write's guess isn't dropped a frame early.
      await new Promise<void>((resolve) => notifyManager.schedule(resolve))
    },
    [clientsRef, queryClient]
  )
  const refetchHostAgents = useCallback(
    (hostId: string, cancelRefetch = true): Promise<void> =>
      refetchHostQueries(
        hostId,
        { queryKey: homeWorktreeCountsKey(hostId), exact: true },
        cancelRefetch
      ),
    [refetchHostQueries]
  )
  // Cover both Mio catalog and server-workspaces reads; either may have produced a relayed row.
  const refetchWrittenAgents = useCallback(
    async (hostId: string, executionHost?: ExecutionHostId): Promise<void> => {
      if (!executionHost) {
        await refetchHostAgents(hostId)
        return
      }
      await Promise.all([
        refetchHostAgents(hostId),
        refetchHostQueries(hostId, {
          queryKey: hostScopeKey(hostId),
          type: 'active',
          predicate: (query) => query.queryKey[2] === hostServerWorkspacesQuery.family
        })
      ])
    },
    [refetchHostAgents, refetchHostQueries]
  )
  return { refetchHostAgents, refetchWrittenAgents }
}
