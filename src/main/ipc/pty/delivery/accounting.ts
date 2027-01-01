import {
  PTY_DELIVERY_RESYNC_TIMEOUT_MS,
  PTY_RENDERER_ACTIVE_PTY_IN_FLIGHT_RESERVE_CHARS,
  PTY_RENDERER_INTERACTIVE_RESERVE_CHARS,
  PTY_RENDERER_IN_FLIGHT_HIGH_WATER_CHARS,
  PTY_RENDERER_TOTAL_IN_FLIGHT_HIGH_WATER_CHARS
} from './constants'
import type { PtyIpcSession } from '../session'
import type { PendingPtyData } from './pty-pending-data-drain-contract'

export function getRendererInFlightCharsForPty(session: PtyIpcSession, id: string): number {
  const accounting = session.rendererDeliveryAccountingByPty.get(id)
  return accounting ? accounting.sentChars - accounting.ackedChars : 0
}

export function recordPtyRendererDeliveryPressure(session: PtyIpcSession, id: string): void {
  session.peakPendingChars = Math.max(
    session.peakPendingChars,
    session.pendingData.totalPendingChars
  )
  session.peakMaxPendingCharsByPty = Math.max(
    session.peakMaxPendingCharsByPty,
    session.pendingData.get(id)?.data.length ?? 0
  )
  session.peakRendererInFlightChars = Math.max(
    session.peakRendererInFlightChars,
    session.rendererInFlightTotalChars
  )
  session.peakMaxRendererInFlightCharsByPty = Math.max(
    session.peakMaxRendererInFlightCharsByPty,
    getRendererInFlightCharsForPty(session, id)
  )
}

export function setPendingPtyData(
  session: PtyIpcSession,
  id: string,
  pending: PendingPtyData
): void {
  session.pendingData.set(id, pending)
  recordPtyRendererDeliveryPressure(session, id)
}

export function clearPendingPtyData(session: PtyIpcSession): void {
  session.pendingData.clear()
}

export function canSendPtyDataToRenderer(
  session: PtyIpcSession,
  id: string,
  options: { interactive?: boolean } = {}
): boolean {
  const totalLimit =
    PTY_RENDERER_TOTAL_IN_FLIGHT_HIGH_WATER_CHARS +
    (options.interactive === true ? PTY_RENDERER_INTERACTIVE_RESERVE_CHARS : 0)
  // Reserve extra credit per PTY so one active pane stays responsive without enabling every background pane to burst.
  const ptyLimit =
    PTY_RENDERER_IN_FLIGHT_HIGH_WATER_CHARS +
    (options.interactive === true ? PTY_RENDERER_ACTIVE_PTY_IN_FLIGHT_RESERVE_CHARS : 0)
  return (
    getRendererInFlightCharsForPty(session, id) < ptyLimit &&
    session.rendererInFlightTotalChars < totalLimit
  )
}

export function clearDeliveryResyncProbe(session: PtyIpcSession): void {
  session.deliveryResyncOutstandingRequestId = null
  if (session.deliveryResyncTimer) {
    clearTimeout(session.deliveryResyncTimer)
    session.deliveryResyncTimer = null
  }
}

export function requestDeliveryResyncForGatedPty(session: PtyIpcSession): void {
  if (
    session.deliveryResyncOutstandingRequestId !== null ||
    !session.mainWindow ||
    session.mainWindow.isDestroyed()
  ) {
    return
  }
  session.deliveryResyncRequestSerial += 1
  const requestId = session.deliveryResyncRequestSerial
  session.deliveryResyncOutstandingRequestId = requestId
  session.deliveryResyncTimer = setTimeout(() => {
    if (session.deliveryResyncOutstandingRequestId !== requestId) {
      return
    }
    clearDeliveryResyncProbe(session)
    // An unanswered probe does not justify resetting accounting; warn once per silent streak.
    if (session.deliveryResyncUnansweredWarnLogged) {
      return
    }
    session.deliveryResyncUnansweredWarnLogged = true
    console.warn('[pty] delivery resync probe unanswered — renderer IPC unresponsive', {
      msSinceLastAck:
        session.lastAckReceivedAtMs === null ? null : Date.now() - session.lastAckReceivedAtMs,
      ...session.readCurrentPtyRendererDeliveryDebugSnapshot()
    })
  }, PTY_DELIVERY_RESYNC_TIMEOUT_MS)
  session.deliveryResyncTimer.unref?.()
  session.mainWindow.webContents.send('pty:requestDeliveryResync', { requestId })
}
