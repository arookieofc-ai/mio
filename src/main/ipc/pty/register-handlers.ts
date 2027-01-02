import { createLocalPtyStartupPromises } from './provider/local-startup-promises'

import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { Store } from '../../persistence/loading-store/store'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { LocalPtyProvider } from '../../providers/local-pty/local-pty-provider'
import type { TerminalStartupCwdMissingDirFallback } from '../../../shared/shell/launch/terminal-startup-cwd'
import {
  getHiddenRendererPtyDeliveryDebug,
  resetRendererScopedHiddenPtyDeliveryState
} from './delivery/pty-hidden-delivery-gate'
import { localProvider } from './provider/registry'
import { finishPtyShutdown } from './provider/liveness'
import type { GetSelectedCodexHomePath, PrepareClaudeAuth } from './host-env/types'
import { installPtyRuntimeController } from './runtime/controller'
import {
  assertWorkspaceAcceptsNewPty as assertWorkspaceAcceptsNewPtyImpl,
  resolvePtySpawnStartupCwd as resolvePtySpawnStartupCwdImpl
} from './host-env/spawn-cwd'
import {
  setInvalidatePendingPtyDrainPolicy,
  setInvalidatePendingPtyDrainPriority,
  invalidatePendingPtyDrainPolicy
} from './delivery/visibility-state'
import {
  setRebindProviderListeners,
  setDidFinishLoadHandler,
  setRendererGateResetState
} from './provider/listener-lifecycle'
import {
  resetRendererDeliveryAccountingForLifecycleReset,
  setResetRendererDeliveryAccountingForLifecycleReset,
  clearRendererDispatcherReadyWatchdog
} from './delivery/debug'
import {
  registerRendererLifecycleResetHandlers,
  clearRendererGateResetHandlers,
  clearDidFinishLoadHandler
} from './delivery/lifecycle-reset'
import { createPtyIpcSession, type PtyIpcSessionOptions, type PtyRendererDelivery } from './session'
import { wirePtyIpcSession } from './delivery/wire-session'
import { configureLocalPtyProvider } from './provider/local-configure'
import { bindProviderListeners } from './provider/bind-listeners'
import { installTerminalViewAttributesIpc } from './ipc/terminal-view-attributes-ipc'
import { adoptStablePane } from './pane/adopt-stable'
import {
  noCodexResumeLaunch,
  prepareCodexResumeHome,
  reconcileSharedRuntimeResumeHome,
  resolveCodexResumeLaunch,
  stripSequencedStartupResumeArgv
} from './host-env/codex-resume'
import { ensureLinuxTerminalMioCliShimDir } from '../../cli/launchers/linux-terminal-mio-cli-shim'

import { bindTerminalPaneStatusLifecycle } from './pane/terminal-pane-status-lifecycle'

export function registerPtyHandlers(
  mainWindow?: PtyRendererDelivery,
  runtime?: MioRuntimeService,
  getSelectedCodexHomePath?: GetSelectedCodexHomePath,
  getSettings?: () => GlobalSettings,
  prepareClaudeAuth?: PrepareClaudeAuth,
  store?: Store,
  options?: PtyIpcSessionOptions
): void {
  if (process.platform === 'linux') {
    const appEnvironment = getAppEnvironment()
    if (appEnvironment.isPackaged()) {
      void ensureLinuxTerminalMioCliShimDir({
        userDataPath: appEnvironment.getPath('userData')
      }).catch(() => {})
    }
  }
  // Reset the outgoing session before neutralizing its bridge, or producer pauses lose their release path.
  resetRendererDeliveryAccountingForLifecycleReset()
  // Cancel the old watchdog and neutralize its reset before new marks can touch the outgoing closure.
  clearRendererDispatcherReadyWatchdog()
  setResetRendererDeliveryAccountingForLifecycleReset(() => {})
  setInvalidatePendingPtyDrainPriority(() => {})
  setInvalidatePendingPtyDrainPolicy(() => {})
  // Provider replacement during registration must not reattach old delivery closures.
  setRebindProviderListeners(() => {})
  registerRendererLifecycleResetHandlers(mainWindow?.webContents)

  const { getLocalPtyStartupPromise, getLocalPtyProviderStartupPromise } =
    createLocalPtyStartupPromises(options)

  const session = createPtyIpcSession({
    mainWindow,
    runtime,
    store,
    getSettings,
    options
  })
  wirePtyIpcSession(session)
  bindTerminalPaneStatusLifecycle(runtime, store)
  configureLocalPtyProvider({
    runtime,
    getSettings,
    getSelectedCodexHomePath,
    trustedTerminalHandleEnv: session.trustedTerminalHandleEnv
  })
  bindProviderListeners(session)
  setRebindProviderListeners(() => bindProviderListeners(session))

  // Reload/crash abandons renderer marks. Reset them before fresh view sync.
  clearRendererGateResetHandlers()
  const resetRendererPtyDeliveryGateState = (): void => {
    const gateDebug = getHiddenRendererPtyDeliveryDebug()
    resetRendererScopedHiddenPtyDeliveryState()
    if (gateDebug.hiddenDeliveryGatedPtyCount > 0) {
      invalidatePendingPtyDrainPolicy()
    }
    // Remove pacing derived from the dead page's hidden marks; fresh reports restore it.
    session.resyncBackgroundedDeliveriesAfterGateReset()
  }
  if (mainWindow) {
    setRendererGateResetState({
      contents: mainWindow.webContents,
      load: resetRendererPtyDeliveryGateState,
      gone: resetRendererPtyDeliveryGateState
    })
    mainWindow.webContents.on?.('did-finish-load', resetRendererPtyDeliveryGateState)
    mainWindow.webContents.on?.('render-process-gone', resetRendererPtyDeliveryGateState)
  }

  // Only in-process PTYs are reload orphans; daemon sessions intentionally survive.
  clearDidFinishLoadHandler()
  if (mainWindow && localProvider instanceof LocalPtyProvider) {
    const lp = localProvider
    const finishLoadHandler = () => {
      // Keep generations monotonic but skip recovery sweeps until restore re-adopts live PTYs (#5787).
      const generation = lp.advanceGeneration()
      if (
        typeof mainWindow.webContents.id === 'number' &&
        options?.isRecoveryReloadInFlight?.(mainWindow.webContents.id)
      ) {
        return
      }
      // The retained onExit callback releases ownership only after physical process exit.
      lp.killOrphanedPtys(generation - 1)
    }
    setDidFinishLoadHandler(finishLoadHandler, mainWindow.webContents)
    mainWindow.webContents.on?.('did-finish-load', finishLoadHandler)
  }

  const assertWorkspaceAcceptsNewPty = (
    worktreeId: string | undefined,
    sessionId?: string,
    cwd?: string,
    passiveWslRestore?: boolean,
    connectionId?: string | null
  ): Promise<void> | void =>
    assertWorkspaceAcceptsNewPtyImpl(
      store,
      worktreeId,
      sessionId,
      cwd,
      passiveWslRestore,
      connectionId
    )
  const resolvePtySpawnStartupCwd = (
    worktreeId: string | undefined,
    cwd: string | undefined,
    missingDirFallback?: TerminalStartupCwdMissingDirFallback,
    connectionId?: string | null
  ): string | undefined =>
    resolvePtySpawnStartupCwdImpl(store, worktreeId, cwd, missingDirFallback, connectionId)
  const prepareCodexResumeHomeBound = (
    args: Parameters<typeof prepareCodexResumeHome>[1]
  ): ReturnType<typeof prepareCodexResumeHome> =>
    prepareCodexResumeHome(options?.prepareCodexSessionResume, args)
  const adoptStablePaneBound = (args: Parameters<typeof adoptStablePane>[2]) =>
    adoptStablePane(runtime, store, {
      ...args,
      onAdopted: (result) => session.sendPtySpawnedToRenderer(result.id)
    })

  // Resolve by PTY owner so CLI operations also reach remote providers.
  installPtyRuntimeController({
    runtime,
    store,
    adoptStablePane: adoptStablePaneBound,
    getLocalPtyStartupPromise,
    getLocalPtyProviderStartupPromise,
    prepareCodexResumeHome: prepareCodexResumeHomeBound,
    resolveCodexResumeLaunch,
    noCodexResumeLaunch,
    reconcileSharedRuntimeResumeHome,
    stripSequencedStartupResumeArgv,
    assertWorkspaceAcceptsNewPty,
    resolvePtySpawnStartupCwd,
    requestSerializedBuffer: session.requestSerializedBuffer,
    shutdownProviderAndDetectExit: session.shutdownProviderAndDetectExit,
    rememberSyntheticKillExit: session.rememberSyntheticKillExit,
    rememberRetiredRejectedPty: session.rememberRetiredRejectedPty,
    sendPtyExitToRenderer: session.sendPtyExitToRenderer,
    sendPtySpawnedToRenderer: session.sendPtySpawnedToRenderer,
    finishPtyShutdown,
    getSettings,
    getSelectedCodexHomePath,
    prepareClaudeAuth,
    options,
    trustedTerminalHandleEnv: session.trustedTerminalHandleEnv,
    retiredRejectedPtyIds: session.retiredRejectedPtyIds,
    mainWindow,
    transitionSpawnHiddenRendererPtyDeliveryState:
      session.transitionSpawnHiddenRendererPtyDeliveryState,
    syncPtyBackgroundedDelivery: session.syncPtyBackgroundedDelivery
  })

  installTerminalViewAttributesIpc(session)
}
