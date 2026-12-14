import {
  reduceStructuredAgentSession,
  type StructuredAgentSessionState
} from '../../../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import { NATIVE_CHAT_INITIAL_LIMIT } from '../../../viewport/history/native-chat-pagination'
import type { StructuredAgentSessionReadSnapshot } from './structured-agent-session-read-owner-contract'

type StructuredAgentSessionReadHistoryRetentionOptions = {
  getSnapshot: () => StructuredAgentSessionReadSnapshot
  setSnapshot: (next: StructuredAgentSessionReadSnapshot) => void
  observeSubmissions: (state: StructuredAgentSessionState) => void
  isDisposed: () => boolean
  isUnused: () => boolean
}

/** A deep read stays loaded while a reader holds it; without readers it trims back to its first page. */
export function createStructuredAgentSessionReadHistoryRetention({
  getSnapshot,
  setSnapshot,
  observeSubmissions,
  isDisposed,
  isUnused
}: StructuredAgentSessionReadHistoryRetentionOptions) {
  let parked = false
  const readers = new Set<symbol>()

  const trim = (ownLimit?: number): void => {
    if (isDisposed() || parked || readers.size > 0) {
      return
    }
    const snapshot = getSnapshot()
    const state = reduceStructuredAgentSession(snapshot.state, { type: 'trim-history', ownLimit })
    if (state === snapshot.state && !snapshot.loadingOlder) {
      return
    }
    if (state.submissions !== snapshot.state.submissions) {
      observeSubmissions(state)
    }
    setSnapshot({
      ...snapshot,
      state,
      loadingOlder: false,
      olderHistoryGeneration: snapshot.olderHistoryGeneration + 1
    })
  }

  const trimAll = (): void => {
    if (isDisposed()) {
      return
    }
    parked = false
    const snapshot = getSnapshot()
    if (snapshot.initialHistoryAutoLoad) {
      setSnapshot({ ...snapshot, initialHistoryAutoLoad: false })
    }
    trim()
  }

  const retain = (): ((keepLoaded?: boolean) => void) => {
    parked = false
    const reader = Symbol('history-reader')
    readers.add(reader)
    return (keepLoaded?: boolean) => {
      if (!readers.delete(reader)) {
        return
      }
      parked = keepLoaded === true
      if (!parked && isUnused()) {
        trim(NATIVE_CHAT_INITIAL_LIMIT)
      } else if (!parked && !getSnapshot().initialHistoryAutoLoad) {
        trim()
      }
    }
  }

  const forget = (): void => readers.clear()

  return { trim, trimAll, retain, forget }
}
