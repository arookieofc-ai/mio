import {
  canonicalAgentSessionAccountSelection,
  type AgentSessionAccountSelection
} from '../../../../../../../shared/agent-session/options/protocol/agent-session-execution-options'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { encodeNativeChatTranscriptIdentity } from '../../../../../../../shared/native-chat/transcript/messages/native-chat-transcript-retention'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'

// Composer-local per-chat choice: never a host preference or a global account switch.
const selections = new Map<string, AgentSessionAccountSelection>()
const listeners = new Map<string, Set<() => void>>()

export type NativeChatAccountSelectionScope = {
  sessionId: string
  target: RuntimeClientTarget
  agent: string
}

// Host, agent and session, so a reused id cannot read another chat's choice.
function selectionKey(scope: NativeChatAccountSelectionScope): string {
  return encodeNativeChatTranscriptIdentity([
    getRuntimeTargetHostId(scope.target),
    scope.agent,
    scope.sessionId
  ])
}

export function getNativeChatAccountSelection(
  scope: NativeChatAccountSelectionScope
): AgentSessionAccountSelection | undefined {
  return selections.get(selectionKey(scope))
}

export function setNativeChatAccountSelection(
  scope: NativeChatAccountSelectionScope,
  raw: AgentSessionAccountSelection | undefined
): void {
  const key = selectionKey(scope)
  const selection = canonicalAgentSessionAccountSelection(raw)
  if (selection === undefined) {
    if (!selections.delete(key)) {
      return
    }
  } else {
    const current = selections.get(key)
    if (current !== undefined && current.accountId === selection.accountId) {
      return
    }
    selections.set(key, selection)
  }
  for (const listener of listeners.get(key) ?? []) {
    listener()
  }
}

export function subscribeToNativeChatAccountSelection(
  scope: NativeChatAccountSelectionScope,
  listener: () => void
): () => void {
  const key = selectionKey(scope)
  let set = listeners.get(key)
  if (!set) {
    set = new Set()
    listeners.set(key, set)
  }
  set.add(listener)
  return () => {
    set.delete(listener)
    if (set.size === 0) {
      listeners.delete(key)
    }
  }
}
