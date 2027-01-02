import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { emptyPtyRendererDeliveryDebugSnapshot } from '../../../../../shared/terminal/pty/diagnostics/pty-delivery-diagnostics'
import { noopUnsubscribe } from '../web-storage'

export function createPtyApi(): NonNullable<Partial<PreloadApi>['pty']> {
  return {
    spawn: () => Promise.reject(new Error('Local PTYs are unavailable in the web client.')),
    write: () => {},
    writeAccepted: () => Promise.resolve(false),
    resize: () => {},
    claimViewport: () => {},
    // Web clients have no local PTYs; runtime attention arrives through terminal.list.
    getTerminalAttention: () => Promise.resolve({}),
    reportGeometry: () => {},
    signal: () => {},
    // Web panes clear the host buffer via the terminal.clearBuffer runtime RPC.
    clearBuffer: () => {},
    // Likewise terminal.resetInputModes.
    resetInputModes: () => {},
    kill: () => Promise.resolve(),
    killFenced: () => Promise.resolve({ outcome: 'refused', reason: 'unsupported' }),
    // Web panes hold no local terminal, so this client never admits an Agent Sleep of one.
    sleepAdmitted: () => Promise.resolve({ admitted: false, terminalHandle: null }),
    ackColdRestore: () => {},
    // Web panes never transit main's hidden-delivery gate, so there is no drop latch.
    ackHiddenOutputRestoreApplied: () => {},
    ackData: () => {},
    onDeliveryResyncRequest: () => noopUnsubscribe,
    respondDeliveryResync: () => {},
    // Why: web terminals bypass main's delivery gate; a zero-in-flight reply keeps the watchdog idle.
    reportRendererDeliveryState: () =>
      Promise.resolve({ inFlightTotalChars: 0, inFlightPtyCount: 0, msSinceLastAck: null }),
    getPtyDataListenerCount: () => 0,
    rendererDispatcherReady: () => {},
    setActiveRendererPty: () => {},
    setRendererPtyVisible: () => {},
    setHiddenRendererPty: () => {},
    setPtyDeliveryInterest: () => {},
    // Why: remote-runtime PTYs are never hidden-gate markable, so there's no main-side responder to feed.
    publishTerminalViewAttributes: () => {},
    hasChildProcesses: () => Promise.resolve(false),
    getForegroundProcess: () => Promise.resolve(null),
    inspectProcess: () => Promise.reject(new Error('terminal_liveness_unavailable')),
    // Why: paired web panes cannot provide a local post-boundary process scan.
    confirmForegroundProcess: () => Promise.resolve(null),
    // Why: a paired client's terminals belong to the host, whose Codex settings this client does not own.
    isCodexOnSharedServer: () => Promise.resolve({ joined: false }),
    disableCodexSharedServerAutoStart: () => Promise.resolve(false),
    stopCodexSharedServer: () => Promise.resolve(false),
    openedBeforeClaudeAccounts: () => Promise.resolve(false),
    claudeDiffPanelMayAutoOpen: () => Promise.resolve(false),
    // Why: the paired host owns its daemons; this client has none to stop.
    readNewerDaemonHeldScreen: () => Promise.resolve(null),
    reopenNewerDaemonTerminals: () => Promise.resolve({ reopened: false }),
    getCwd: () => Promise.resolve('~'),
    getSize: () => Promise.resolve(null),
    listSessions: () => Promise.resolve([]),
    getAuthoritativeBufferSnapshotCapabilities: (ids) =>
      Promise.resolve(ids.map((id) => ({ id, authoritative: false }))),
    hasPty: () => Promise.resolve(null),
    // Why: no local main owns a paired client's session, so the move stays in this window.
    moveLeafToNewTab: () => Promise.resolve({ status: 'not_held' }),
    getMainBufferSnapshot: () => Promise.resolve(null),
    getPlaceholderImages: () => Promise.resolve([]),
    // Why: remote-runtime PTYs skip local main (no side-effect source); renderer byte parsing stays authoritative.
    onSideEffect: () => noopUnsubscribe,
    getSideEffectSnapshot: () => Promise.resolve(null),
    getRendererDeliveryDebugSnapshot: () =>
      Promise.resolve(emptyPtyRendererDeliveryDebugSnapshot()),
    resetRendererDeliveryDebug: () => Promise.resolve(),
    onData: () => noopUnsubscribe,
    onReplay: () => noopUnsubscribe,
    onModelRestoreNeeded: () => noopUnsubscribe,
    onHiddenOutputActivity: () => noopUnsubscribe,
    onExit: () => noopUnsubscribe,
    onSpawned: () => noopUnsubscribe,
    onSerializeBufferRequest: () => noopUnsubscribe,
    onClearBufferRequest: () => noopUnsubscribe,
    onResetInputModesRequest: () => noopUnsubscribe,
    sendSerializedBuffer: () => {},
    declarePendingPaneSerializer: () => Promise.resolve(0),
    settlePaneSerializer: () => Promise.resolve(),
    clearPendingPaneSerializer: () => Promise.resolve(),
    reportRendererSerializerReady: () => Promise.resolve(),
    management: {
      asyncIoHealth: () => Promise.resolve({ state: 'unsupported' as const }),
      listSessions: () => Promise.resolve({ sessions: [], degraded: false }),
      killAll: () => Promise.resolve({ killedCount: 0, remainingCount: 0, killedSessionIds: [] }),
      killOne: () => Promise.resolve({ success: false }),
      restart: () => Promise.resolve({ success: false }),
      // Why: web clients can't inspect the host daemon's pid record; 'unknown' keeps the banner hidden.
      macTccAttribution: () =>
        Promise.resolve({ health: 'unknown' as const, folderAccessMismatch: null }),
      // Why: the TCC row belongs to the host's app bundle, which a web client cannot reach.
      resetFolderAccess: () => Promise.resolve({ outcome: 'unsupported' as const }),
      // Why: the host daemon's /proc evidence is not reachable from a web client.
      severedDaemon: () => Promise.resolve({ severed: null }),
      restartSeveredDaemon: () =>
        Promise.resolve({ status: 'refused' as const, reason: 'not-severed' as const })
    }
  }
}

export { createSshApi } from './web-ssh-api'
