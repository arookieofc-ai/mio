import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId
} from '../../../../src/shared/execution-host/execution-host'
import { getRepoIdFromWorktreeId } from '../../../../src/shared/worktree/id'
import {
  hostRepoCatalogQuery,
  NO_HOST_LIST_INPUT,
  relayedHostRepoCatalogQuery
} from '../../host-screen/catalog/host-list-queries'
import type { HostRepoCatalogRow } from '../../host-screen/host-screen-reply-schema'
import { useHostQuery } from '../../query/host-query'
import type { ConnectionState } from '../../transport/connection/connection-state'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

/** Resolves a worktree's repo catalog row on its execution host; prefers matching host when repo ids collide. */
export function useWorktreeHostRepo(args: {
  hostId: string
  client: RpcClient | null
  connState: ConnectionState
  worktreeId: string
  executionHost: string | null | undefined
}): HostRepoCatalogRow | undefined {
  const { hostId, client, connState, worktreeId, executionHost } = args
  const exec = normalizeExecutionHostId(executionHost) ?? LOCAL_EXECUTION_HOST_ID
  const { data: repos } = useHostQuery(
    exec === LOCAL_EXECUTION_HOST_ID ? hostRepoCatalogQuery : relayedHostRepoCatalogQuery,
    { hostId, client },
    { exec },
    NO_HOST_LIST_INPUT,
    { enabled: connState === 'connected' }
  )
  const repoId = getRepoIdFromWorktreeId(worktreeId)
  const twins = repos?.catalog.filter((candidate) => candidate.id === repoId) ?? []
  return twins.length === 1
    ? twins[0]
    : twins.find((candidate) => getRepoExecutionHostId(candidate) === exec)
}
