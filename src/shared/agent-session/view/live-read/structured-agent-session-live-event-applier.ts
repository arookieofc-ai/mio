import type { AgentJournalCursor } from '../../journal/agent-session-journal-identity'
import type { AgentSessionSubscribeEvent } from '../../agent-session-wire'
import type { AgentSessionCurrentRequestsMarker } from '../../requests/agent-session-current-requests-wire'

type LiveReadEventApplierDeps = {
  applyEvent: (event: AgentSessionSubscribeEvent, options?: { opensSubscription: true }) => void
  getCursor: () => AgentJournalCursor | null
  sessionId: string
  subscribeRetryNow: (retryNow: () => void) => () => void
}

type LiveReadRequestReader = {
  observe: (marker: AgentSessionCurrentRequestsMarker | undefined) => void
  retryNow: () => void
}

export function createLiveReadEventApplier(
  args: LiveReadEventApplierDeps,
  isStopped: () => boolean,
  reconnectScheduler: { retryNow: () => void },
  requestReader: LiveReadRequestReader
): {
  apply: (event: AgentSessionSubscribeEvent, options?: { opensSubscription: true }) => void
  dispose: () => void
} {
  let appliedCursor: AgentJournalCursor | null = null
  const stopHostContactWatch = args.subscribeRetryNow(() => {
    reconnectScheduler.retryNow()
    requestReader.retryNow()
  })
  const apply = (
    event: AgentSessionSubscribeEvent,
    options?: { opensSubscription: true }
  ): void => {
    if (event.type === 'end') {
      args.applyEvent(event, options)
      return
    }
    let admitted = true
    if (event.type === 'snapshot' || event.type === 'reset') {
      appliedCursor = event.page.liveCursor ?? event.page.window.nextCursor
    } else {
      const stored = args.getCursor()
      const live = appliedCursor
      const cursor =
        live && (!stored || stored.epoch !== live.epoch || live.sequence >= stored.sequence)
          ? live
          : stored
      admitted =
        (cursor?.epoch ?? null) === event.batch.cursor.epoch &&
        !(cursor && event.batch.cursor.sequence < cursor.sequence)
      if (admitted) {
        appliedCursor = event.batch.cursor
      }
    }
    args.applyEvent(event, options)
    if (isStopped() || !admitted) {
      return
    }
    if (options?.opensSubscription || event.currentRequests?.sessionId === args.sessionId) {
      requestReader.observe(event.currentRequests)
    }
  }
  return { apply, dispose: stopHostContactWatch }
}
