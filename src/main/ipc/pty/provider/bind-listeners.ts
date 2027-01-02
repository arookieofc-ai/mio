import { directPtyEvents } from '../../../ssh/direct/direct-ssh-pty'
import type { IPtyProvider } from '../../../providers/pty/provider-contract'
import { isCurrentPtyExit, ptyOwnership } from './ownership-state'
import { wslBridgePtyPresence } from '../../../agent-hooks/wsl-relay/wsl-bridge-pty-presence'
import {
  localBackgroundStreamUnsub,
  localDataUnsub,
  localExitUnsub,
  localWriteUnavailableUnsub,
  setLocalBackgroundStreamUnsub,
  setLocalDataUnsub,
  setLocalExitUnsub,
  setLocalWriteUnavailableUnsub
} from './listener-lifecycle'
import { localProvider } from './registry'
import { clearProviderPtyState } from './state-cleanup'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'
import { visibleRendererPtys } from '../delivery/visibility-state'
import { markPtyEscapeBoundaryUnknown } from '../delivery/pty-escape-boundary'
import { discardPendingPtyDataAcrossGap } from '../delivery/accept'
import type { PtyIpcSession } from '../session'
import { publishPtyEndpointLoss } from '../../../runtime/terminal/pty-endpoint-loss-signal'

export function bindProviderListeners(session: PtyIpcSession): void {
  localDataUnsub?.()
  localExitUnsub?.()
  localBackgroundStreamUnsub?.()
  localWriteUnavailableUnsub?.()

  // Daemon death invalidates every session; notify background panes too so they can remount (STA-2373).
  setLocalWriteUnavailableUnsub(
    localProvider.onWriteUnavailable?.((payload) => {
      // Before the window check: a headless host has no window, only remote streams.
      publishPtyEndpointLoss(payload.id)
      session.runtime?.notePtyEndpointLoss(payload.id)
      if (
        !session.mainWindow ||
        session.mainWindow.isDestroyed() ||
        (typeof session.mainWindow.webContents.isDestroyed === 'function' &&
          session.mainWindow.webContents.isDestroyed())
      ) {
        return
      }
      session.mainWindow.webContents.send('pty:writeUnavailable', { id: payload.id })
    }) ?? null
  )

  // Apply thinning facts in stream order; gaps require snapshot restore and change transient-scan authority.
  setLocalBackgroundStreamUnsub(
    localProvider.onBackgroundStreamEvent?.((payload) => {
      if (payload.kind === 'backgroundMarker') {
        session.runtime?.setPtyTransientFactDelegation(
          payload.id,
          payload.background,
          payload.scanSeedAnsi,
          payload.mode2031PendingSubscribe
        )
        return
      }
      if (payload.kind === 'dataGap') {
        // The kept tail may start inside an escape whose head the provider dropped.
        markPtyEscapeBoundaryUnknown(payload.id)
        discardPendingPtyDataAcrossGap(session, payload.id)
        session.runtime?.notePtyDataGap(payload.id, payload.sequenceChars ?? payload.droppedChars)
        session.sendModelRestoreNeededMarker(
          payload.id,
          'hidden-drop',
          session.runtime?.getPtyOutputSequence(payload.id)
        )
        return
      }
      session.runtime?.emitDaemonPtyTransientFact(payload.id, payload.fact)
    }) ?? null
  )

  // Feed the runtime unless the emitting provider already did via configure().
  const data: Parameters<IPtyProvider['onData']>[0] = (payload) => {
    const rawLength = payload.sequenceChars ?? payload.data.length
    const outputSeq = payload.runtimeFed
      ? session.runtime?.getPtyOutputSequence(payload.id)
      : session.runtime?.onPtyData(
          payload.id,
          payload.data,
          Date.now(),
          rawLength,
          payload.transformed
        )
    session.acceptPtyDataForRenderer(payload, outputSeq)
  }
  const exit: Parameters<IPtyProvider['onExit']>[0] = (payload) => {
    if (!isCurrentPtyExit(payload)) {
      return
    }
    // Its distro's hook relay may idle out once no bridge terminal remains.
    wslBridgePtyPresence.noteExited(payload.id)
    const syntheticExit = session.consumeSyntheticKillExit(payload.id, payload.incarnationId)
    // Daemon restart replaces processes while their panes survive.
    const settleRestartStop = payload.replacedByRestart
      ? session.runtime?.intentionalPtyStops?.mark(
          payload.id,
          'replaced',
          payload.incarnationId ?? null
        )
      : undefined
    try {
      if (!payload.runtimeFed) {
        const viewShown = MIO_LAYOUT_OWNER_IS_MAIN && visibleRendererPtys.has(payload.id)
        clearProviderPtyState(payload.id, { exitProven: true })
        ptyOwnership.delete(payload.id)
        if (syntheticExit) {
          session.runtime?.markPtyStopRequested(payload.id)
        }
        void session.runtime?.onPtyExit(payload.id, payload.code, payload.incarnationId, {
          providerExitObserved: true,
          ...(viewShown ? { viewShown } : {}),
          ...(payload.cause ? { cause: payload.cause } : {}),
          ...(payload.hostLost ? { hostLost: true } : {})
        })
      }
      // Control replies may overtake stream data; physical exit must still retire late output.
      if (syntheticExit) {
        return
      }
      // Exit cause belongs to runtime records; preserve the renderer event contract.
      session.sendPtyExitToRenderer({
        id: payload.id,
        code: payload.code,
        ...(payload.incarnationId ? { incarnationId: payload.incarnationId } : {})
      })
    } finally {
      settleRestartStop?.(true)
    }
  }
  const sources = [localProvider, directPtyEvents]
  const dataListeners = sources.map((source) => source.onData(data))
  const exitListeners = sources.map((source) => source.onExit(exit))
  setLocalDataUnsub(() => dataListeners.forEach((remove) => remove()))
  setLocalExitUnsub(() => exitListeners.forEach((remove) => remove()))
}
