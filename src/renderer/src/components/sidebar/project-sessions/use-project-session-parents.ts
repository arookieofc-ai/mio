import { useEffect, useMemo, useState } from 'react'
import { getActivityThreadExecutionHostId } from '@/components/activity/thread-list/activity-thread-actions'
import type { AgentPaneThread } from '@/components/activity/threads/activity-thread-types'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store'
import { subscribeRuntimeHostConnectionState } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  chatPaneKey,
  chatPaneKeySessionId
} from '../../../../../shared/agent-session/view/chat-pane-address'
import { appendToGroup } from '../../../../../shared/collections/grouped-by'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  getManagedMiodSshTargetId,
  type ManagedMiodEnvironmentSummary
} from '../../../../../shared/execution-host/managed-miod-execution-host'

type HostParents = ReadonlyMap<string, ReadonlyMap<string, string>>

/** Resolve the runtime host that can answer `agentActivity.sessionParents` for a thread, including managed-miod SSH hosts. */
export function resolveProjectSessionParentsHostId(
  thread: Pick<AgentPaneThread, 'worktree' | 'repo'>,
  defaultHostId: ExecutionHostId,
  managedRuntimeBySshTarget: ReadonlyMap<string, ExecutionHostId>
): ExecutionHostId {
  const runtimeOwner = thread.worktree.runtimeOwnerEnvironmentId?.trim()
  if (runtimeOwner) {
    return toRuntimeExecutionHostId(runtimeOwner)
  }
  const hostId = getActivityThreadExecutionHostId(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: AgentPaneThread is the structural superset the helper expects; Pick narrows only the declared surface
    thread as AgentPaneThread,
    defaultHostId
  )
  const parsed = parseExecutionHostId(hostId)
  if (parsed?.kind === 'ssh') {
    const managedRuntimeHostId = managedRuntimeBySshTarget.get(parsed.targetId)
    if (managedRuntimeHostId) {
      return managedRuntimeHostId
    }
  }
  return hostId
}

async function readParents(target: RuntimeClientTarget, ids: string[], signal: AbortSignal) {
  const edges = new Map<string, string>()
  for (let start = 0; start < ids.length; start += 500) {
    const sessionIds = ids.slice(start, start + 500)
    const result = await callRuntimeRpc<Record<string, string>>(
      target,
      'agentActivity.sessionParents',
      { sessionIds },
      { background: true, suppressFeatureInteraction: true, signal }
    )
    for (const id of sessionIds) {
      const parent = result[id]
      if (typeof parent === 'string' && parent !== id) {
        edges.set(id, parent)
      }
    }
  }
  return edges
}

export function useProjectSessionParents(
  threads: readonly AgentPaneThread[],
  defaultHostId: ExecutionHostId,
  known: ReadonlyMap<string, string>,
  enabled: boolean
): ReadonlyMap<string, string> {
  const runtimeEnvironments = useAppStore((state) =>
    enabled
      ? // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the store slices type this loosely; runtime entries are always ManagedMiodEnvironmentSummary
        (state.runtimeEnvironments as readonly ManagedMiodEnvironmentSummary[] | undefined)
      : undefined
  )
  const managedRuntimeBySshTarget = useMemo(() => {
    const map = new Map<string, ExecutionHostId>()
    for (const environment of runtimeEnvironments ?? []) {
      const targetId = getManagedMiodSshTargetId(environment)
      const envId = environment.id.trim()
      if (targetId && envId && !map.has(targetId)) {
        map.set(targetId, toRuntimeExecutionHostId(envId))
      }
    }
    return map
  }, [runtimeEnvironments])
  const requestKey = useMemo(() => {
    const byHost = new Map<string, string[]>()
    if (enabled) {
      const seenPerHost = new Map<string, Set<string>>()
      const addForHost = (host: ExecutionHostId, id: string) => {
        let seen = seenPerHost.get(host)
        if (!seen) {
          seen = new Set()
          seenPerHost.set(host, seen)
        }
        if (seen.has(id)) {
          return
        }
        seen.add(id)
        appendToGroup(byHost, host, id)
      }
      for (const thread of threads) {
        const id = chatPaneKeySessionId(thread.paneKey)
        if (id && !thread.savedProjectChat && !known.has(thread.paneKey)) {
          const host = resolveProjectSessionParentsHostId(
            thread,
            defaultHostId,
            managedRuntimeBySshTarget
          )
          addForHost(host, id)
          // Local coordinators record remote SSH workers in local `remote_dispatches`.
          if (host !== LOCAL_EXECUTION_HOST_ID) {
            addForHost(LOCAL_EXECUTION_HOST_ID, id)
          }
        }
      }
    }
    // Status updates reorder rows without changing which sessions need ancestry.
    for (const ids of byHost.values()) {
      ids.sort()
    }
    return JSON.stringify([...byHost].sort(([a], [b]) => a.localeCompare(b)))
  }, [threads, defaultHostId, known, enabled, managedRuntimeBySshTarget])
  const requests = useMemo((): [string, string[]][] => JSON.parse(requestKey), [requestKey])
  const [parents, setParents] = useState<HostParents>(new Map())
  useEffect(() => {
    const cleanups = requests.map(([host, ids]) => {
      const target = structuredAgentSessionTargetForHost(host)
      if (!target) {
        return
      }
      let controller: AbortController | undefined
      const refresh = () => {
        controller?.abort()
        controller = new AbortController()
        const { signal } = controller
        void readParents(target, ids, signal)
          .then((edges) => {
            if (!signal.aborted) {
              setParents((current) => new Map(current).set(host, edges))
            }
          })
          .catch(() => {
            // Offline and older hosts keep their live and retained links.
          })
      }
      const unsubscribe =
        target.kind === 'environment'
          ? subscribeRuntimeHostConnectionState(target.environmentId, refresh)
          : undefined
      if (target.kind === 'local') {
        refresh()
      }
      return () => {
        unsubscribe?.()
        controller?.abort()
      }
    })
    return () => cleanups.forEach((cleanup) => cleanup?.())
  }, [requests])
  return useMemo(() => {
    if (!enabled || !parents.size) {
      return known
    }
    const merged = new Map(known)
    // Apply remote hosts first, then local fallback so each session's own host takes precedence.
    const orderedRequests = [...requests].sort(([a], [b]) =>
      a === LOCAL_EXECUTION_HOST_ID ? 1 : b === LOCAL_EXECUTION_HOST_ID ? -1 : 0
    )
    for (const [host, ids] of orderedRequests) {
      const edges = parents.get(host)
      for (const id of ids) {
        const key = chatPaneKey(id)
        if (merged.has(key)) {
          continue
        }
        const parent = edges?.get(id)
        if (parent) {
          merged.set(key, chatPaneKey(parent))
        }
      }
    }
    return merged
  }, [enabled, known, parents, requests])
}
