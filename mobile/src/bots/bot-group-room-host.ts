import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import { workspaceRouteHref } from '../navigation/workspace-execution-host'
/** Route href for a group room; relayed rooms ride `executionHost` like workspace routes. */
export function botGroupRouteHref(
  pairedHostId: string,
  groupId: string,
  executionHost?: ExecutionHostId,
  threadId?: string
): string {
  const base = `/h/${encodeURIComponent(pairedHostId)}/group/${encodeURIComponent(groupId)}${
    threadId ? `?threadId=${encodeURIComponent(threadId)}` : ''
  }`
  return executionHost && executionHost !== LOCAL_EXECUTION_HOST_ID
    ? workspaceRouteHref(base, executionHost)
    : base
}
