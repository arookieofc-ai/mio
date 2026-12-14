import type { StructuredAgentSessionState } from './structured-agent-session-reducer'
import {
  MAX_RETAINED_ITEMS,
  MAX_RETAINED_OWN_ITEMS,
  mergeSubmissions,
  trimRetainedItems
} from '../structured-agent-session-item-retention'
import { readAgentJournalTurn } from '../../lifecycle/records/agent-session-turn-record'
import { agentSessionHasOlderTranscript } from '../../conversation-context/agent-session-context-clear'

export function trimmedHistoryContainsTurn(
  items: StructuredAgentSessionState['items'],
  retainedCount: number
): boolean {
  for (let index = 0; index < items.length - retainedCount; index++) {
    if (readAgentJournalTurn(items[index].body) !== null) {
      return true
    }
  }
  return false
}

export function trimStructuredAgentSessionHistory(
  state: StructuredAgentSessionState,
  /** Fewer own rows to keep than the retention cap, for a transcript no reader shows. */
  ownLimit = MAX_RETAINED_OWN_ITEMS
): StructuredAgentSessionState {
  const items = trimRetainedItems(
    state.items,
    Math.min(ownLimit, MAX_RETAINED_OWN_ITEMS),
    Math.min(4 * ownLimit, MAX_RETAINED_ITEMS)
  )
  if (
    items === state.items &&
    state.retainedOwnItemLimit === MAX_RETAINED_OWN_ITEMS &&
    state.retainedItemCap === MAX_RETAINED_ITEMS
  ) {
    return state
  }
  const lostTurnRow = trimmedHistoryContainsTurn(state.items, items.length)
  return {
    ...state,
    items,
    retainedOwnItemLimit: MAX_RETAINED_OWN_ITEMS,
    retainedItemCap: MAX_RETAINED_ITEMS,
    submissions: mergeSubmissions(state.submissions, [], items),
    hasOlder: agentSessionHasOlderTranscript(items, state.hasOlder || items !== state.items),
    ...(lostTurnRow ? { unloadedTurnRevisions: (state.unloadedTurnRevisions ?? 0) + 1 } : {})
  }
}
