import type { NativeChatRole } from '../../native-chat-types'
import type { AgentJournalRenderItem } from '../../../agent-session/journal/agent-session-journal-types'
import { runningStructuredAgentSessionTurnScope } from '../../../agent-session/view/structured-agent-session-live-turn'
import { appendedOutsideTurnAnchors } from '../../../agent-session/view/structured-agent-session-turn-append'
import { nativeChatOpeningTurnKey } from './native-chat-messages-waiting-behind-live-turn'
import {
  nativeChatTurnLayout,
  nativeChatUserRowOpensTurn,
  type NativeChatOpensTurn,
  type NativeChatTurnMember
} from './native-chat-turn-grouping'
import type { NativeChatTurnJournal, NativeChatTurnMembership } from './native-chat-turn-membership'
import { nativeChatTurnRowAttribution } from './native-chat-turn-row-attribution'

export type ScopedTurnIndex = {
  journal: NativeChatTurnJournal
  anchors: ReadonlyMap<string, string>
  scopes: Map<string, AgentJournalRenderItem['turnScope']>
  anchoring: ReadonlySet<string>
  resolved?: {
    messages: readonly NativeChatTurnMember[]
    turnKeys: readonly (string | undefined)[]
    orderedPrefix: number
  }
}

export function extendScopedTurns(turns: ScopedTurnIndex, journal: NativeChatTurnJournal): boolean {
  const previous = turns.journal
  if (
    previous.latestTurn !== journal.latestTurn ||
    previous.submissions !== journal.submissions ||
    (previous.items !== journal.items &&
      !appendedOutsideTurnAnchors(previous.items, journal.items, journal.submissions))
  ) {
    return false
  }
  for (let index = previous.items.length; index < journal.items.length; index++) {
    const item = journal.items[index]!
    if (turns.scopes.has(item.itemId)) {
      turns.resolved = undefined
    }
    turns.scopes.set(item.itemId, item.turnScope)
  }
  turns.journal = journal
  return true
}

export function scopedMembership(
  messages: readonly NativeChatTurnMember[],
  turns: ScopedTurnIndex,
  opensTurn: NativeChatOpensTurn
): NativeChatTurnMembership {
  const { journal, anchors, scopes: itemScopes, anchoring } = turns
  const running = runningStructuredAgentSessionTurnScope(journal)
  const runningKey = running.kind === 'turn' ? anchors.get(running.turnItemId) : undefined
  const previous = opensTurn === nativeChatUserRowOpensTurn ? turns.resolved : undefined
  let prefix = 0
  if (previous) {
    const limit = Math.min(messages.length, previous.messages.length)
    while (prefix < limit && messages[prefix] === previous.messages[prefix]) {
      prefix++
    }
  }
  const pending = prefix ? messages.slice(prefix) : messages
  const scopes = nativeChatTurnRowAttribution(pending, journal.items, itemScopes)
  const runningRecordLoaded = running.kind === 'turn' && scopes.has(running.turnItemId)
  const unresolvedRowIds = new Set<string>()
  let reusable = scopes === itemScopes && opensTurn === nativeChatUserRowOpensTurn
  const resolved = pending.map((message, index) => {
    if (previous?.messages[prefix + index] === message) {
      return previous.turnKeys[prefix + index]
    }
    const scope = scopes.get(message.id)
    if (!scope || scope.kind === 'unknown') {
      reusable = false
    }
    if (scope?.kind === 'unknown') {
      unresolvedRowIds.add(message.id)
      return undefined
    }
    if (message.unsent === true) {
      return undefined
    }
    const turnKey =
      scope?.kind === 'turn' && scope.turnItemId ? anchors.get(scope.turnItemId) : undefined
    if (!opensTurn(message) || turnKey === message.id) {
      return turnKey
    }
    return turnKey === undefined || anchoring.has(message.id) ? message.id : turnKey
  })
  let turnKeys = resolved
  if (previous && prefix) {
    const priorKeys =
      prefix === previous.turnKeys.length ? previous.turnKeys : previous.turnKeys.slice(0, prefix)
    turnKeys = priorKeys.concat(resolved)
  }
  const { drawOrder, orderedPrefix } = nativeChatTurnLayout(
    messages,
    turnKeys,
    anchoring,
    Math.min(prefix, previous?.orderedPrefix ?? 0)
  )
  turns.resolved = reusable ? { messages, turnKeys: turnKeys.slice(), orderedPrefix } : undefined
  return {
    turnKeys,
    unresolvedRowIds,
    liveTurnKey:
      runningKey ??
      nativeChatOpeningTurnKey(messages, turnKeys, journal) ??
      newestNativeChatUserTurnKey(messages, turnKeys),
    drawOrder,
    ...(runningKey !== undefined && !runningRecordLoaded ? { partialTurnKey: runningKey } : {})
  }
}

// Use the owning turn’s liveness: its rows remain live while a newer prompt waits behind it.
export function isNativeChatRowInLiveWorkingTurn(
  turnKey: string | undefined,
  liveTurnKey: string | undefined,
  working: boolean,
  membershipUnresolved = false
): boolean {
  return (
    !membershipUnresolved &&
    working &&
    (liveTurnKey ? turnKey === liveTurnKey : turnKey === undefined)
  )
}

export function newestNativeChatUserTurnKey(
  messages: readonly { role: NativeChatRole; unsent?: boolean }[],
  turnKeys: readonly (string | undefined)[]
): string | undefined {
  const index = messages.findLastIndex(
    (message) => message.role === 'user' && message.unsent !== true
  )
  return index === -1 ? undefined : turnKeys[index]
}
