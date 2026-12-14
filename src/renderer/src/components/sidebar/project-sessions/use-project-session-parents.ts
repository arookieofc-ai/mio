import { useEffect, useMemo, useRef, useState } from 'react'
import { getActivityThreadExecutionHostId } from '@/components/activity/thread-list/activity-thread-actions'
import type { AgentPaneThread } from '@/components/activity/threads/activity-thread-types'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { subscribeRuntimeHostConnectionState } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  chatPaneKey,
  chatPaneKeySessionId
} from '../../../../../shared/agent-session/view/chat-pane-address'
import { appendToGroup } from '../../../../../shared/collections/grouped-by'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { reuseEqualJson } from '../../../../../shared/reuse-equal-json'

type Requests = Record<string, string[]>
type HostParents = ReadonlyMap<string, ReadonlyMap<string, string>>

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
  const previous = useRef<Requests>({})
  const requests = useMemo(() => {
    const byHost = new Map<string, string[]>()
    if (enabled) {
      for (const thread of threads) {
        const id = chatPaneKeySessionId(thread.paneKey)
        if (id && !thread.savedProjectChat && !known.has(thread.paneKey)) {
          appendToGroup(byHost, getActivityThreadExecutionHostId(thread, defaultHostId), id)
        }
      }
    }
    // Status updates reorder rows without changing which sessions need ancestry.
    for (const ids of byHost.values()) {
      ids.sort()
    }
    return reuseEqualJson(previous.current, Object.fromEntries(byHost))
  }, [threads, defaultHostId, known, enabled])
  const [parents, setParents] = useState<HostParents>(new Map())
  useEffect(() => {
    previous.current = requests
    const cleanups = Object.entries(requests).map(([host, ids]) => {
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
    for (const [host, ids] of Object.entries(requests)) {
      const edges = parents.get(host)
      for (const id of ids) {
        const parent = edges?.get(id)
        if (parent) {
          merged.set(chatPaneKey(id), chatPaneKey(parent))
        }
      }
    }
    return merged
  }, [enabled, known, parents, requests])
}
