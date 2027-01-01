import {
  setResetRendererDeliveryAccountingForLifecycleReset,
  setClearRendererDispatcherReadyWatchdog
} from './debug'
import {
  setInvalidatePendingPtyDrainPolicy,
  setInvalidatePendingPtyDrainPriority
} from './visibility-state'
import { setClearBackgroundedDeliverySyncForPty } from '../provider/listener-lifecycle'
import {
  canSendPtyDataToRenderer,
  clearDeliveryResyncProbe,
  clearPendingPtyData,
  setPendingPtyData
} from './accounting'
import { readCurrentPtyRendererDeliveryDebugSnapshot } from './debug-snapshot'
import {
  armDispatcherReadyWatchdog,
  clearDispatcherReadyWatchdog,
  flushPendingData,
  invalidatePendingPtyDrainClassification,
  schedulePendingDataFlush
} from './flush'
import { sendModelRestoreNeededMarker } from './payload'
import {
  resyncBackgroundedDeliveriesAfterGateReset,
  syncPtyBackgroundedDelivery,
  updateProducerFlowControl
} from './producer-sync'
import { acceptPtyDataForRenderer, rendererPtyIsKnownHidden } from './accept'
import {
  consumeSyntheticKillExit,
  rememberRetiredRejectedPty,
  rememberSyntheticKillExit,
  sendPtyExitToRenderer,
  sendPtySpawnedToRenderer
} from './exit'
import { transitionSpawnHiddenRendererPtyDeliveryState } from './hidden-transition'
import { requestSerializedBuffer } from '../ipc/serialize-buffer'
import { shutdownProviderAndDetectExit } from '../provider/shutdown-detect'
import type { PtyIpcSession } from '../session'

export function wirePtyIpcSession(session: PtyIpcSession): void {
  session.canSendPtyDataToRenderer = (id, options) => canSendPtyDataToRenderer(session, id, options)
  session.schedulePendingDataFlush = (delayMs) => schedulePendingDataFlush(session, delayMs)
  session.flushPendingData = () => flushPendingData(session)
  session.sendModelRestoreNeededMarker = (id, reason, markerSeq) =>
    sendModelRestoreNeededMarker(session, id, reason, markerSeq)
  session.updateProducerFlowControl = (id) => updateProducerFlowControl(session, id)
  session.readCurrentPtyRendererDeliveryDebugSnapshot = () =>
    readCurrentPtyRendererDeliveryDebugSnapshot(session)
  session.clearDeliveryResyncProbe = () => clearDeliveryResyncProbe(session)
  session.clearPendingPtyData = () => clearPendingPtyData(session)
  session.setPendingPtyData = (id, pending) => setPendingPtyData(session, id, pending)
  session.clearDispatcherReadyWatchdog = () => clearDispatcherReadyWatchdog(session)
  session.armDispatcherReadyWatchdog = () => armDispatcherReadyWatchdog(session)
  session.acceptPtyDataForRenderer = (payload, outputSeq) =>
    acceptPtyDataForRenderer(session, payload, outputSeq)
  session.sendPtyExitToRenderer = (payload) => sendPtyExitToRenderer(session, payload)
  session.sendPtySpawnedToRenderer = (id) => sendPtySpawnedToRenderer(session, id)
  session.requestSerializedBuffer = (ptyId, opts) => requestSerializedBuffer(session, ptyId, opts)
  session.shutdownProviderAndDetectExit = (provider, id, opts) =>
    shutdownProviderAndDetectExit(provider, id, opts)
  session.rememberSyntheticKillExit = (id, incarnationId) =>
    rememberSyntheticKillExit(session, id, incarnationId)
  session.rememberRetiredRejectedPty = (id) => rememberRetiredRejectedPty(session, id)
  session.consumeSyntheticKillExit = (id, incarnationId) =>
    consumeSyntheticKillExit(session, id, incarnationId)
  session.syncPtyBackgroundedDelivery = (id, caller) =>
    syncPtyBackgroundedDelivery(session, id, caller)
  session.resyncBackgroundedDeliveriesAfterGateReset = () =>
    resyncBackgroundedDeliveriesAfterGateReset(session)
  session.transitionSpawnHiddenRendererPtyDeliveryState = (id, hidden) =>
    transitionSpawnHiddenRendererPtyDeliveryState(session, id, hidden)
  session.rendererPtyIsKnownHidden = rendererPtyIsKnownHidden

  setClearBackgroundedDeliverySyncForPty((id: string) => {
    session.backgroundedDeliverySyncByPty.delete(id)
  })
  if (session.runtime) {
    session.runtime.onRemoteTerminalViewPresenceChanged = (id) =>
      session.syncPtyBackgroundedDelivery(id, 'remote-view')
  }

  setResetRendererDeliveryAccountingForLifecycleReset(() => {
    // Replacement views restore from main's authoritative history, so dead-page pending delivery can be discarded.
    session.lastLifecycleResetClearedChars = session.rendererInFlightTotalChars
    session.rendererLifecycleResetCount += 1
    // Resume producers before discarding the dead page's pending bytes and credits.
    session.producerFlowControl.releaseAll()
    session.clearDeliveryResyncProbe()
    session.deliveryResyncUnansweredWarnLogged = false
    session.rendererDeliveryAccountingByPty.clear()
    session.rendererInFlightTotalChars = 0
    session.clearPendingPtyData()
    session.pendingOverflowMarkedPtys.clear()
    session.rendererDeliveryRestoreNeededPtys.clear()
    // Hold sends until the replacement dispatcher exists, or dropped sends recreate permanent debt.
    session.rendererPtyDispatcherReady = false
    // Recover if the readiness handshake never arrives; a real handshake cancels the watchdog.
    session.armDispatcherReadyWatchdog()
  })
  // Re-registration must be able to cancel this closure's readiness watchdog.
  setClearRendererDispatcherReadyWatchdog(session.clearDispatcherReadyWatchdog)
  setInvalidatePendingPtyDrainPriority((id, schedule) =>
    invalidatePendingPtyDrainClassification(session, id, schedule)
  )
  setInvalidatePendingPtyDrainPolicy((id, schedule) =>
    invalidatePendingPtyDrainClassification(session, id, schedule)
  )
}
