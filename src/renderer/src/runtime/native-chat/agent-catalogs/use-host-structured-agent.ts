import { useAppViewExternalStore } from '@/store/retained-views/app-state-view'
import { useRuntimeHostStatusViewSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useCallback, useMemo } from 'react'
import type { AgentSessionRegisteredAgent } from '../../../../../shared/agent-session/agent-discovery/agent-session-registered-agents'
import { isAgentSessionHandleProvider } from '../../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  lastVerifiedRuntimeStatus,
  type RuntimeEnvironmentStatus
} from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import {
  readHostStructuredAgentsForRuntime,
  subscribeHostStructuredAgents,
  type HostStructuredAgentsStatuses
} from './host-structured-agents'
import { useHostStructuredAgentsVersion } from './chat-provider-agents'
export { useHostStructuredAgentsVersion } from './chat-provider-agents'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const EMPTY_RUNTIME_STATUSES: ReadonlyMap<string, RuntimeEnvironmentStatus> = new Map()

/** Catalog revision and stable single-host statuses map for host-scoped agent catalogs; wakes only on catalog updates or this host's paired runtimeId changes. */
export function useHostAgentCatalogRevision(executionHostId?: string): {
  revision: string
  statuses: HostStructuredAgentsStatuses
} {
  const agentsVersion = useHostStructuredAgentsVersion()
  const parsed = executionHostId ? parseExecutionHostId(executionHostId) : null
  const environmentId = parsed?.kind === 'runtime' ? parsed.environmentId : null
  const runtimeId = useRuntimeHostStatusViewSelector(environmentId, (entry) =>
    environmentId === null ? null : (lastVerifiedRuntimeStatus(entry)?.runtimeId ?? null)
  )
  const statuses = useMemo<HostStructuredAgentsStatuses>(() => {
    if (environmentId === null) {
      return undefined
    }
    if (runtimeId === null) {
      return EMPTY_RUNTIME_STATUSES
    }
    return new Map<string, RuntimeEnvironmentStatus>([
      [
        environmentId,
        {
          status: {
            runtimeId,
            rendererGraphEpoch: 0,
            graphStatus: 'ready',
            authoritativeWindowId: null,
            liveTabCount: 0,
            liveLeafCount: 0
          },
          checkedAt: 0
        }
      ]
    ])
  }, [environmentId, runtimeId])
  return {
    revision: `${agentsVersion}:${runtimeId ?? ''}`,
    statuses
  }
}

/** Whether a chat may carry images: what its session's options report said, else what its host
 *  registered for the agent, else what every build has always sent the agents it ships. An unlisted
 *  agent claims nothing. */
export function structuredAgentAcceptsImages(
  record: AgentSessionRegisteredAgent | undefined,
  agent: string,
  reported?: boolean
): boolean {
  return (
    reported ?? (record ? record.capabilities.imagePrompts : isAgentSessionHandleProvider(agent))
  )
}

/** The agent's record as the chat's host listed it; undefined until (or unless) it has. */
export function useHostStructuredAgent(
  target: RuntimeClientTarget,
  agent: string
): AgentSessionRegisteredAgent | undefined {
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const runtimeId = useRuntimeHostStatusViewSelector(environmentId, (entry) =>
    environmentId === null ? null : lastVerifiedRuntimeStatus(entry)?.runtimeId
  )
  const executionHostId =
    environmentId === null ? LOCAL_EXECUTION_HOST_ID : toRuntimeExecutionHostId(environmentId)
  const read = useCallback(
    () =>
      readHostStructuredAgentsForRuntime(executionHostId, runtimeId)?.find(
        (row) => row.agent === agent
      ),
    [agent, executionHostId, runtimeId]
  )
  return useAppViewExternalStore(subscribeHostStructuredAgents, read, read)
}
