import { restorePersistedStructuredLaunchState } from '@/lib/agent-session/launch/structured-agent-session-launch-reload'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  getStructuredAgentSessionLaunchAccount,
  getStructuredAgentSessionLaunchSelection
} from '../../../lib/agent-session/launch/structured-agent-session-launch-options'
import type { AgentSessionAccountSelection } from '../../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import {
  useStructuredAgentSessionLaunchFailure,
  useStructuredAgentSessionLaunchLifecycle
} from '@/lib/agent-session/launch/structured-agent-session-launch-registry'
import {
  subscribeStructuredAgentLaunchStatus,
  getStructuredLaunchStateBySessionId
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import {
  structuredAgentSessionLaunchHasRetainedInput,
  getStructuredAgentSessionLaunchResumes
} from '@/lib/agent-session/launch/structured-agent-session-launch-input'
import {
  relaunchFailedStructuredAgentSessionWithMessage,
  sendMessageToStartingStructuredAgentSession
} from '../../../lib/agent-session/launch/structured-agent-session-launch-message'
import {
  relaunchFailedStructuredAgentSessionForMessage,
  retryStructuredAgentSessionLaunch
} from '@/lib/agent-session/launch/structured-agent-session-launch'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type StructuredAgentSessionLaunchView = {
  kind: 'new' | 'resume'
  /** The encoded selection the launch seeded, shown until the host names the model. */
  seedOptions?: Readonly<Record<string, string>>
  explicitOptions?: Readonly<Record<string, string>>
  /** Where the chat runs; its own config may replace the listed default. */
  worktree?: string
  /** Its paired server has not said what create seeds yet; picks wait for it. */
  seedPending?: true
  /** Per-chat Claude account chosen before create; carried when the host advertises create support. */
  account?: AgentSessionAccountSelection
}

function useLaunchView(
  sessionId: string,
  worktreeId: string | null | undefined,
  launching: boolean,
  target: RuntimeClientTarget,
  agent: string
): StructuredAgentSessionLaunchView | undefined {
  const owner = useMemo(() => {
    let snapshot = getStructuredAgentSessionLaunchSelection(sessionId)
    const read = () => {
      const current = getStructuredAgentSessionLaunchSelection(sessionId)
      if (current) {
        snapshot = current
      } else if (snapshot && !snapshot.seedPending) {
        // Keep the explicit pick above the saved model until the first options answer.
        snapshot = { ...snapshot, seedPending: true }
      }
      return snapshot
    }
    return {
      read,
      subscribe: (notify: () => void) =>
        subscribeStructuredAgentLaunchStatus(() => {
          // Capture accepted picks even if retirement precedes React rendering.
          read()
          notify()
        })
    }
  }, [sessionId])
  const selection = useSyncExternalStore(owner.subscribe, owner.read, () => null)
  const account = useSyncExternalStore(
    useCallback((notify: () => void) => subscribeStructuredAgentLaunchStatus(() => notify()), []),
    () => getStructuredAgentSessionLaunchAccount({ sessionId, target, agent }),
    () => undefined
  )
  const [intent, setIntent] = useState<{
    sessionId: string
    kind: StructuredAgentSessionLaunchView['kind'] | null
  }>(() => ({
    sessionId,
    kind: launching ? (getStructuredAgentSessionLaunchResumes(sessionId) ? 'resume' : 'new') : null
  }))
  if (intent.sessionId !== sessionId) {
    setIntent({
      sessionId,
      kind: launching
        ? getStructuredAgentSessionLaunchResumes(sessionId)
          ? 'resume'
          : 'new'
        : null
    })
  }
  const seedPending = launching && (!selection || selection.seedPending === true)
  return useMemo(
    () =>
      intent.kind
        ? {
            kind: intent.kind,
            ...(selection?.seed ? { seedOptions: selection.seed } : {}),
            ...(seedPending ? { seedPending: true as const } : {}),
            ...(selection?.explicit ? { explicitOptions: selection.explicit } : {}),
            ...(account !== undefined ? { account } : {}),
            ...(worktreeId ? { worktree: toRuntimeWorktreeSelector(worktreeId) } : {})
          }
        : undefined,
    [intent.kind, selection?.seed, selection?.explicit, seedPending, worktreeId, account]
  )
}

export function useNativeChatProvisionalLaunch(
  worktreeId: string | null | undefined,
  sessionId: string,
  target: RuntimeClientTarget,
  agent: string
) {
  const lifecycle = useStructuredAgentSessionLaunchLifecycle(worktreeId ?? '', sessionId)
  const retainedInput = structuredAgentSessionLaunchHasRetainedInput(worktreeId ?? '', sessionId)
  useEffect(() => {
    if (worktreeId && retainedInput && !getStructuredLaunchStateBySessionId(sessionId)) {
      restorePersistedStructuredLaunchState(worktreeId, sessionId)
    }
  }, [worktreeId, sessionId, retainedInput])
  const failure = useStructuredAgentSessionLaunchFailure(worktreeId ?? '', sessionId)
  const launch = useLaunchView(
    sessionId,
    worktreeId,
    lifecycle !== null && !retainedInput,
    target,
    agent
  )
  const retry = useCallback(() => {
    if (worktreeId) {
      retryStructuredAgentSessionLaunch(worktreeId, sessionId)
    }
  }, [sessionId, worktreeId])
  const starting = lifecycle === 'pending' || (lifecycle === 'visibility-unknown' && !retainedInput)
  const sendThroughLaunch = useCallback(
    (
      text: string,
      requiresSession: boolean,
      send: () => boolean | 'queued'
    ): boolean | 'queued' => {
      if (starting) {
        // Attachments and skills are prepared against the live chat, so only plain text waits for it.
        return (
          !requiresSession &&
          !!worktreeId &&
          sendMessageToStartingStructuredAgentSession(worktreeId, sessionId, text) !== null
        )
      }
      if (lifecycle !== 'failed' || !worktreeId) {
        return send()
      }
      if (!requiresSession && text.trim()) {
        return relaunchFailedStructuredAgentSessionWithMessage(worktreeId, sessionId, text) !== null
      }
      relaunchFailedStructuredAgentSessionForMessage(worktreeId, sessionId)
      return false
    },
    [lifecycle, sessionId, starting, worktreeId]
  )
  return {
    lifecycle,
    launch,
    failure,
    retry,
    starting,
    sendThroughLaunch,
    transportEnabled: retainedInput || lifecycle === null || lifecycle === 'published'
  }
}
