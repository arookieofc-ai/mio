import {
  canonicalAgentSessionAccountSelection,
  type AgentSessionAccountSelection
} from '../../../../../src/shared/agent-session/options/protocol/agent-session-execution-options'

// Composer-local per-chat choice, keyed by the chat's transcript identity: never a host preference.
const selections = new Map<string, AgentSessionAccountSelection>()
const listeners = new Map<string, Set<() => void>>()

export function getMobileNativeChatAccountSelection(
  sessionKey: string
): AgentSessionAccountSelection | undefined {
  return selections.get(sessionKey)
}

export function setMobileNativeChatAccountSelection(
  sessionKey: string,
  raw: AgentSessionAccountSelection | undefined
): void {
  const selection = canonicalAgentSessionAccountSelection(raw)
  if (selection === undefined) {
    if (!selections.delete(sessionKey)) {
      return
    }
  } else {
    const current = selections.get(sessionKey)
    if (current !== undefined && current.accountId === selection.accountId) {
      return
    }
    selections.set(sessionKey, selection)
  }
  for (const listener of listeners.get(sessionKey) ?? []) {
    listener()
  }
}

export function subscribeToMobileNativeChatAccountSelection(
  sessionKey: string,
  listener: () => void
): () => void {
  let set = listeners.get(sessionKey)
  if (!set) {
    set = new Set()
    listeners.set(sessionKey, set)
  }
  set.add(listener)
  return () => {
    set.delete(listener)
    if (set.size === 0) {
      listeners.delete(sessionKey)
    }
  }
}
