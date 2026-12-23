import {
  canonicalAgentSessionAccountSelection,
  type AgentSessionAccountSelection
} from '../../../../../../../shared/agent-session/options/protocol/agent-session-execution-options'

// Composer-local per-chat choice: never a host preference or a global account switch.
const selections = new Map<string, AgentSessionAccountSelection>()
const listeners = new Map<string, Set<() => void>>()

export function getNativeChatAccountSelection(
  sessionId: string
): AgentSessionAccountSelection | undefined {
  return selections.get(sessionId)
}

export function setNativeChatAccountSelection(
  sessionId: string,
  raw: AgentSessionAccountSelection | undefined
): void {
  const selection = canonicalAgentSessionAccountSelection(raw)
  if (selection === undefined) {
    if (!selections.delete(sessionId)) {
      return
    }
  } else {
    const current = selections.get(sessionId)
    if (current !== undefined && current.accountId === selection.accountId) {
      return
    }
    selections.set(sessionId, selection)
  }
  for (const listener of listeners.get(sessionId) ?? []) {
    listener()
  }
}

export function subscribeToNativeChatAccountSelection(
  sessionId: string,
  listener: () => void
): () => void {
  let set = listeners.get(sessionId)
  if (!set) {
    set = new Set()
    listeners.set(sessionId, set)
  }
  set.add(listener)
  return () => {
    set.delete(listener)
    if (set.size === 0) {
      listeners.delete(sessionId)
    }
  }
}
