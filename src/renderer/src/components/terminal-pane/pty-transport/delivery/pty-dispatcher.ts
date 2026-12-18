import {
  clearProcessedPtyCharTotal,
  deliverPtyDataWithDeferredAck,
  exposeE2eTerminalPtyAckGate,
  getProcessedPtyCharTotals
} from './terminal-pty-ack-gate'
import { bufferPreHandlerPtyData } from './pty-pre-handler-buffer'
import { deliverPtyExitToHandlers } from './pty-exit-delivery'
import {
  clearReceivedPtyCharTotal,
  isPtyPushDeliveryBlackholed,
  recordPtyDataReceived,
  startTerminalDeliveryWatchdog
} from './terminal-delivery-watchdog'
import { recordTerminalFreezeBreadcrumb } from '../../render-health/diagnostics/terminal-freeze-breadcrumbs'
import { installTerminalFreezeReport } from '../../render-health/diagnostics/terminal-freeze-report'
import {
  bufferPtyShutdownData,
  bufferPtyShutdownReplayData,
  isPtyDataHandlerShutdownPending,
  ptyDataHandlers,
  ptyDataSidecars,
  ptyExitHandlers,
  ptyReplayHandlers
} from '../shutdown/pty-shutdown-data-suspension'
import { markCommittedPtyShutdowns } from '../shutdown/pty-shutdown-exit-deferral'
import { resyncRendererPtyVisibilityClaims } from './pty-renderer-delivery-claims'

// One IPC listener per channel routes by PTY ID, avoiding MaxListenersExceededWarning across many panes.

export type PtyDataMeta = {
  seq?: number
  rawLength?: number
  transformed?: boolean
  background?: boolean
  /** Main dropped this PTY's buffered output at the pending cap; repaint from the main-owned snapshot, not the live stream. */
  droppedOutput?: boolean
  /** Main can't prove this chunk starts at escape-parser ground: inside an escape, or 'unknown' after bytes it never saw. */
  midEscape?: true | 'unknown'
}

/** Sidecar PTY-data observers, invoked AFTER the primary handler so a side-effect-only watcher can't delay xterm rendering. */
/** Per-PTY replay handlers on a dedicated pty:replay channel so the renderer can engage the replay guard and suppress xterm auto-replies. */
const ptyExitSidecars = new Map<
  string,
  Set<(code: number, context: { hadPrimary: boolean }) => void>
>()
export const ptyWriteUnavailableHandlers = new Map<string, () => void>()
let ptyDispatcherAttached = false

let pushListenerUnsubscribes: (() => void)[] = []

/** Detach and re-subscribe every push-channel listener; called by the delivery watchdog on a confirmed wedge. */
export function reattachPtyDispatcherPushListeners(): void {
  recordTerminalFreezeBreadcrumb('push-listeners-reattach', {
    staleListenerCount: pushListenerUnsubscribes.length
  })
  const stale = pushListenerUnsubscribes
  pushListenerUnsubscribes = []
  for (const unsubscribe of stale) {
    unsubscribe()
  }
  attachPtyPushListeners()
  resyncRendererPtyVisibilityClaims()
}

export function ensurePtyDispatcher(): void {
  if (ptyDispatcherAttached) {
    return
  }
  ptyDispatcherAttached = true
  exposeE2eTerminalPtyAckGate()
  installTerminalFreezeReport()
  attachPtyPushListeners()
  startTerminalDeliveryWatchdog({
    reattachPushListeners: reattachPtyDispatcherPushListeners,
    hasAttachedPtys: () => ptyDataHandlers.size > 0
  })
}

function attachPtyPushListeners(): void {
  const unsubscribes = pushListenerUnsubscribes
  unsubscribes.push(
    window.api.pty.onData((payload) => {
      // Why: e2e-only wedge simulation — drop the chunk exactly like the field failure (no receive count, ACK, or dispatch).
      if (isPtyPushDeliveryBlackholed()) {
        return
      }
      handleDispatchedPtyData(payload)
    })
  )
  attachPtySecondaryPushListeners(unsubscribes)
}

function handleDispatchedPtyData(
  payload: {
    id: string
    data: string
    seq?: number
    rawLength?: number
    transformed?: boolean
    background?: boolean
    droppedOutput?: boolean
  } & Pick<PtyDataMeta, 'midEscape'>
): void {
  let meta: PtyDataMeta | undefined
  if (typeof payload.seq === 'number') {
    meta ??= {}
    meta.seq = payload.seq
  }
  if (typeof payload.rawLength === 'number') {
    meta ??= {}
    meta.rawLength = payload.rawLength
  }
  if (payload.transformed === true) {
    meta ??= {}
    meta.transformed = true
  }
  if (payload.background === true) {
    meta ??= {}
    meta.background = true
  }
  if (payload.droppedOutput === true) {
    meta ??= {}
    meta.droppedOutput = true
  }
  if (payload.midEscape) {
    meta = { ...meta, midEscape: payload.midEscape }
  }
  const chars = payload.rawLength ?? payload.data.length
  const dispatch = (): void => {
    if (isPtyDataHandlerShutdownPending(payload.id)) {
      // Why: teardown output is speculative until the owner verifies sleep; retain it so a failed attempt resumes without losing terminal data.
      bufferPtyShutdownData(payload.id, payload.data, meta)
      return
    }
    const handler = ptyDataHandlers.get(payload.id)
    if (handler) {
      handler(payload.data, meta)
    } else {
      bufferPreHandlerPtyData(payload.id, payload.data, meta)
    }
    const sidecars = ptyDataSidecars.get(payload.id)
    if (sidecars && sidecars.size > 0) {
      // Why: snapshot before iterating — watchers often unsubscribe (or subscribe siblings) mid-iteration, and mutating the live Set would skip or double-fire.
      const snapshot = Array.from(sidecars)
      for (const watcher of snapshot) {
        watcher(payload.data)
      }
    }
  }
  recordPtyDataReceived(payload.id, chars)
  // Why deferred: main budgets by bytes PARSED not received; ACK fires when xterm consumes, and undelivered chunks settle at return so no PTY stays backpressured.
  deliverPtyDataWithDeferredAck(payload.id, chars, dispatch)
}

function attachPtySecondaryPushListeners(unsubscribes: (() => void)[]): void {
  const unsubscribeWriteUnavailable = window.api.pty.onWriteUnavailable?.((payload) => {
    ptyWriteUnavailableHandlers.get(payload.id)?.()
  })
  if (unsubscribeWriteUnavailable) {
    unsubscribes.push(unsubscribeWriteUnavailable)
  }
  unsubscribes.push(
    window.api.pty.onReplay((payload) => {
      if (bufferPtyShutdownReplayData(payload.id, payload.data)) {
        return
      }
      ptyReplayHandlers.get(payload.id)?.(payload.data)
    })
  )
  unsubscribes.push(
    window.api.pty.onExit((payload) => {
      if (payload.preserveRendererBinding === true) {
        // Why: host-initiated remote sleep has no requester transaction in this renderer; classify its ordered exit before pane cleanup runs.
        markCommittedPtyShutdowns([payload.id])
      }
      // Why: main drops its accounting on exit; drop totals too so a reused id restarts at zero on both sides.
      clearProcessedPtyCharTotal(payload.id)
      clearReceivedPtyCharTotal(payload.id)
      const sidecars = ptyExitSidecars.get(payload.id)
      if (sidecars) {
        ptyExitSidecars.delete(payload.id)
      }
      const primary = ptyExitHandlers.get(payload.id)
      if (primary) {
        // Why: one-shot owner — remove before invoking so a throwing callback can't stay registered for a duplicate exit.
        ptyExitHandlers.delete(payload.id)
      }
      deliverPtyExitToHandlers({
        ptyId: payload.id,
        code: payload.code,
        // Buffered exits carry their PTY lifetime because reused IDs can name a new shell (#16970).
        ...(payload.incarnationId ? { incarnationId: payload.incarnationId } : {}),
        ...(payload.replacedByRestart === true ? { replacedByRestart: true } : {}),
        ...(primary ? { primary } : {}),
        sidecars: sidecars ? Array.from(sidecars) : []
      })
    })
  )
  // Why: main probes on suspected lost ACKs; replying with processed totals lets it reconcile instead of resetting blindly.
  const unsubscribeResync = window.api.pty.onDeliveryResyncRequest?.((payload) => {
    window.api.pty.respondDeliveryResync?.({
      requestId: payload.requestId,
      processedCharsByPty: getProcessedPtyCharTotals()
    })
  })
  if (unsubscribeResync) {
    unsubscribes.push(unsubscribeResync)
  }
  // Why: tell main the pty:data listener is live; until it fires, bytes to a listener-less page are dropped-but-counted and pin the delivery gate.
  window.api.pty.rendererDispatcherReady?.()
}

export function subscribeToPtyExit(
  ptyId: string,
  watcher: (code: number, context: { hadPrimary: boolean }) => void
): () => void {
  ensurePtyDispatcher()
  let set = ptyExitSidecars.get(ptyId)
  if (!set) {
    set = new Set()
    ptyExitSidecars.set(ptyId, set)
  }
  set.add(watcher)
  return () => {
    const current = ptyExitSidecars.get(ptyId)
    if (!current) {
      return
    }
    current.delete(watcher)
    if (current.size === 0) {
      ptyExitSidecars.delete(ptyId)
    }
  }
}
