import { useEffect } from 'react'
import type { ExecutionHostId } from '../../../../src/shared/execution-host/execution-host'
import { useHostQuery } from '../../query/host-query'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { scopeRpcClientToExecutionHost } from '../../worktree/execution-hosts/execution-host-scoped-rpc-client'
import { noteUserOpen } from '../../query/user-open-intent'
import {
  folderStatusRefreshKey,
  gitStatusSummaryQuery,
  serverGitStatusSummaryQuery
} from '../changes/mobile-git-status-query'

const NO_INPUT = {}

/** One attached worktree's status summary, read on its own server when relayed. */
export function useFolderWorktreeStatus(args: {
  hostId: string
  /** The paired desktop's client while connected and the row can be read, else null. */
  client: RpcClient | null
  routeHost: ExecutionHostId | undefined
  worktreeId: string
  subscribed: boolean
  refreshers: Set<() => void>
}) {
  const { hostId, client, routeHost, worktreeId, subscribed, refreshers } = args
  const rowClient = client && routeHost ? scopeRpcClientToExecutionHost(client, routeHost) : client
  const status = useHostQuery(
    routeHost ? serverGitStatusSummaryQuery : gitStatusSummaryQuery,
    { hostId, client: rowClient },
    { exec: routeHost ?? 'local', worktree: worktreeId },
    NO_INPUT,
    { subscribed }
  )
  const refetch = status.refetch
  useEffect(() => {
    // The folder's explicit Refresh is a user act, so this row's read may wake a stopped distro.
    const refresh = () => {
      noteUserOpen(folderStatusRefreshKey(hostId, worktreeId))
      void refetch()
    }
    refreshers.add(refresh)
    return () => {
      refreshers.delete(refresh)
    }
  }, [hostId, worktreeId, refetch, refreshers])
  return status
}
