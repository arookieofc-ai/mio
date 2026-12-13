import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  setMagpieCachedValue
} from '@/runtime/magpie/magpie-query-cache'
import type {
  MagpieAgentSummary,
  MagpieAgentsResponse
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

function toErrorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

async function runAgentAction(
  target: RuntimeClientTarget,
  action:
    | { kind: 'setModel'; agent: string; model: string; effort?: string }
    | { kind: 'disconnect'; agent: string },
  onSuccess: (agents: MagpieAgentSummary[]) => void,
  onBusyChange: (agent: string | null) => void
): Promise<void> {
  onBusyChange(action.agent)
  try {
    const response =
      action.kind === 'setModel'
        ? await callRuntimeRpc<MagpieAgentsResponse>(target, 'magpie.setAgentModel', {
            agent: action.agent,
            model: action.model,
            ...(action.effort !== undefined ? { effort: action.effort } : {})
          })
        : await callRuntimeRpc<MagpieAgentsResponse>(target, 'magpie.disconnectAgent', {
            agent: action.agent
          })
    onSuccess(response.agents)
  } catch (cause) {
    toast.error(toErrorMessage(cause))
  } finally {
    onBusyChange(null)
  }
}

export function useMagpieAgentsData(target: RuntimeClientTarget, refreshNonce: number) {
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [agents, setAgentsState] = useState<MagpieAgentSummary[] | null>(() =>
    getMagpieCachedValue<MagpieAgentSummary[]>(buildTarget(environmentId), 'agents')
  )
  const [agentsLoading, setAgentsLoading] = useState(false)
  const [agentsError, setAgentsError] = useState<string | null>(null)
  const [agentActionBusy, setAgentActionBusy] = useState<string | null>(null)

  const setAgents = useCallback(
    (next: MagpieAgentSummary[]) => {
      setMagpieCachedValue(buildTarget(environmentId), 'agents', next)
      setAgentsState(next)
    },
    [environmentId]
  )

  useEffect(() => {
    let cancelled = false
    const requestTarget = buildTarget(environmentId)
    const cached = getMagpieCachedValue<MagpieAgentSummary[]>(requestTarget, 'agents')
    if (cached) {
      setAgentsState(cached)
    }
    const force = refreshNonce > 0
    setAgentsLoading(force || cached === null)
    setAgentsError(null)
    void loadMagpieCached({
      target: requestTarget,
      sliceKey: 'agents',
      force,
      loader: async () =>
        (await callRuntimeRpc<MagpieAgentsResponse>(requestTarget, 'magpie.agents', {})).agents
    })
      .then((nextAgents) => {
        if (!cancelled) {
          setAgentsState(nextAgents)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setAgentsError(toErrorMessage(cause))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAgentsLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [environmentId, refreshNonce])

  const setAgentModel = useCallback(
    (agent: string, model: string, effort?: string) => {
      return runAgentAction(
        buildTarget(environmentId),
        { kind: 'setModel', agent, model, ...(effort !== undefined ? { effort } : {}) },
        setAgents,
        setAgentActionBusy
      )
    },
    [environmentId, setAgents]
  )

  const disconnectAgent = useCallback(
    (agent: string) => {
      return runAgentAction(
        buildTarget(environmentId),
        { kind: 'disconnect', agent },
        setAgents,
        setAgentActionBusy
      )
    },
    [environmentId, setAgents]
  )

  return {
    agents,
    setAgents,
    agentsLoading,
    agentsError,
    agentActionBusy,
    setAgentModel,
    disconnectAgent
  }
}
