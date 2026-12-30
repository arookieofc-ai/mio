import { join } from 'node:path'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { BackendServiceCleanup } from '../../backend/service-composition'
import type { Store } from '../../persistence/loading-store/store'
import type { AiVaultSearchSettings } from '../../../shared/ai-vault/search/ai-vault-search-settings'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../shared/workspace-layout/layout-owner-switch'
import { installMiodRelayAndAccount } from '../miod-mio-account'
import { isGuiIsolationMode } from './miod-gui-isolation'
import { MioAccountService } from '../../mio-profiles/mio-account-service'
import type { MiodRelay } from '../miod-relay'
import { desktopLauncherChannel } from '../host-lifecycle/miod-lifecycle'

/** Wires store-backed runtime services that miod owns once the runtime is constructed. */
export async function attachMiodRuntimeServices(args: {
  runtime: MioRuntimeService
  store: Store
  registerCleanup: (cleanup: BackendServiceCleanup) => void
  attachAccounts: () => void
}): ReturnType<typeof installMiodRelayAndAccount> {
  const { runtime, store, registerCleanup } = args
  if (isGuiIsolationMode()) {
    return createGuiIsolationExternalServices(getAppEnvironment().getPath('userData'))
  }
  // Open existing assignments before attaching the status store can restart a limited worker.
  runtime.getExistingOrchestrationDb()
  // Agent detection answers RPC before release reclaim, and must count Mio's copies then too.
  const { provideManagedAgentDetection } =
    await import('../../runtime/rpc/methods/host-management/managed-copy-detection')
  provideManagedAgentDetection()

  const { installFirstWorkRenameHookSubscription } =
    await import('../../agent-hooks/first-work/first-work-rename-hook-subscription')
  const { firstWorkRenameDeps } =
    await import('../../agent-hooks/first-work/first-work-rename-runtime')
  registerCleanup(installFirstWorkRenameHookSubscription(firstWorkRenameDeps(store, runtime)))
  const { installAgentTurnWorktreeActivity } =
    await import('../../agent-hooks/runtime/agent-turn-worktree-activity')
  registerCleanup(installAgentTurnWorktreeActivity())

  args.attachAccounts()
  const { startMiodSshHost } = await import('./miod-ssh-host')
  startMiodSshHost({ runtime, store, registerCleanup, desktop: desktopLauncherChannel })
  if (process.platform === 'win32' && desktopLauncherChannel) {
    const { startDesktopWslHosts } = await import('../../wsl/host-lifecycle/wsl-host-startup')
    const { startDesktopWslMoves } = await import('../../wsl/moves/desktop-wsl-moves')
    registerCleanup(await startDesktopWslHosts(store))
    registerCleanup(await startDesktopWslMoves(runtime, store))
  }
  const [
    { onRuntimeEnvironmentStatusSnapshot },
    { resetRuntimeEnvironmentStatusOwners },
    { setRefusedPairingHandlers },
    { forgetManagedMiodAutomaticFailures },
    { handleManagedSharedControlRefusal, recoverRefusedManagedPairing },
    { getProfileUserDataPath }
  ] = await Promise.all([
    import('../../ipc/runtime-environments/status/runtime-environment-status-owner'),
    import('../../ipc/runtime-environments/connections/runtime-environment-request-connections'),
    import('../../ipc/runtime-environments/pairing/runtime-environment-pairing-refusal-registry'),
    import('../../managed-server/lifecycle/miod-managed-tunnel'),
    import('../../ipc/runtime-environments/pairing/runtime-environment-managed-pairing-refusal'),
    import('../../mio-profiles/profile-storage-paths')
  ])
  setRefusedPairingHandlers({
    recover: (environmentId) =>
      recoverRefusedManagedPairing(getProfileUserDataPath(), environmentId),
    sharedControl: (environmentId, refusedPairingKey) =>
      handleManagedSharedControlRefusal(getProfileUserDataPath(), environmentId, refusedPairingKey),
    connectRequested: (environmentId) =>
      forgetManagedMiodAutomaticFailures(getProfileUserDataPath(), environmentId)
  })
  const unsubRuntimeEnvironmentStatus = onRuntimeEnvironmentStatusSnapshot((snapshot) => {
    runtime.notifyRuntimeEnvironmentStatusChanged(snapshot)
  })
  registerCleanup(() => {
    unsubRuntimeEnvironmentStatus()
    resetRuntimeEnvironmentStatusOwners()
  })
  const { wireGitHubIssueLinkTitleFill } =
    await import('../../github/workspace-links/github-issue-link-title-wiring')
  registerCleanup(wireGitHubIssueLinkTitleFill(store, runtime))
  const { installMiodEmulatorBridge } = await import('./miod-emulator-bridge')
  installMiodEmulatorBridge(runtime, registerCleanup)
  const services = await installMiodRelayAndAccount(runtime, registerCleanup)
  const { BotShareClient } = await import('../../bots/sharing/bot-share-client')
  const { skillPackageDownloadOrigins } =
    await import('../../skills/runtime-transfer/skill-client-mediated-transfer')
  const appEnv = getAppEnvironment()
  const userDataPath = appEnv.getPath('userData')
  const isPackaged = appEnv.isPackaged()
  runtime.setBotShareClient(BotShareClient.forProfile(userDataPath), {
    temporaryRoot: join(userDataPath, 'bot-share-downloads'),
    allowedOrigins: skillPackageDownloadOrigins(!isPackaged),
    requireHttps: isPackaged
  })
  // Agents here set Google up through a paired desktop's browser; their key and secret stay here.
  const { installGoogleSetupHostWatch } = await import('../../google/google-setup-host-watch')
  registerCleanup(installGoogleSetupHostWatch(runtime))
  return services
}

function createGuiIsolationExternalServices(userDataPath: string): {
  relay: MiodRelay
  account: MioAccountService
} {
  const account = new MioAccountService({
    userDataPath: () => userDataPath,
    openBrowser: async () => {
      throw new Error('gui_isolation_external_connection_blocked')
    },
    networkDisabled: () => true
  })
  const relay: MiodRelay = {
    status: () => ({ status: 'offline' }),
    onStatus: () => () => {},
    accountChanged: () => {},
    signOutStarted: () => {},
    start: () => {
      throw new Error('gui_isolation_external_connection_blocked')
    }
  }
  return { relay, account }
}

/** Starts session search plus the rule and speech services paired clients read through this host. */
export async function startMiodHostSearchAndModels(
  store: Store,
  userDataPath: string
): Promise<{ apply(settings: AiVaultSearchSettings): void; dispose(): void } | null> {
  if (isGuiIsolationMode()) {
    return null
  }
  const { installMiodSessionSearchService } = await import('./miod-session-search')
  const { sessionSearchScopeCatalogFromStore } =
    await import('../../ai-vault-search/scope/session-search-store-scope-catalog')
  const sessionSearch = await installMiodSessionSearchService({
    userDataPath,
    getSettings: () => store.getSettings(),
    // Workspace/Project scopes resolve through this host's own registrations, read per search.
    getScopeCatalog: () => sessionSearchScopeCatalogFromStore(store, LOCAL_EXECUTION_HOST_ID)
  })
  getAppEnvironment().onWillQuit(() => sessionSearch?.dispose())

  const { startAgentStateRulesLiveUpdates } =
    await import('../../runtime/agent-state-rules/agent-state-rules-live-update')
  startAgentStateRulesLiveUpdates(store, (rules) =>
    console.info(`[miod] agent state rules ${rules.version} (${rules.source})`)
  )
  // Paired phones dictate through this host; keep its model loaded the same way the desktop does.
  const { startSpeechModelWarmup } = await import('../../speech/speech-model-warmup')
  startSpeechModelWarmup(store)
  return sessionSearch
}

export async function repairMiodDuplicatePtyPanes(
  store: Store,
  runtime: MioRuntimeService
): Promise<void> {
  if (isGuiIsolationMode()) {
    return
  }
  if (!MIO_LAYOUT_OWNER_IS_MAIN) {
    return
  }
  const { repairDuplicatePtyPanesOnStart } =
    await import('../../runtime/terminal/identity/moved-pane-owner-rekey')
  // Wait behind earlier writes and persist repair before reconciliation/RPC admission.
  await repairDuplicatePtyPanesOnStart(store, runtime)
}

/** First RPC clients must see a fully published graph. */
export async function publishMiodRuntimeGraph(runtime: MioRuntimeService): Promise<void> {
  if (isGuiIsolationMode()) {
    return
  }
  const { publishHeadlessRuntimeGraph } =
    await import('../../runtime/session-graph/headless-runtime-graph')
  publishHeadlessRuntimeGraph(runtime)
  // Only the runtime can identify running shells and install deferred migrated history.
  void runtime.installPendingMiodMigrationShellHistory().catch((error: unknown) => {
    console.error('[miod-migration] installing pending shell history failed:', error)
  })
}

export async function startMiodManagedRuntimeReleases(runtime: MioRuntimeService): Promise<void> {
  if (isGuiIsolationMode()) {
    return
  }
  const { reclaimManagedRuntimeReleasesAtLaunch, startManagedRuntimeAutoUpdates } =
    await import('../../runtime/rpc/methods/host-management/managed-runtime-install')
  reclaimManagedRuntimeReleasesAtLaunch(runtime)
  startManagedRuntimeAutoUpdates()
}

export function registerMiodRuntimeShutdownSteps(
  runtime: MioRuntimeService,
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): void {
  // Run after RPC stops; later dismissal records save synchronously until exit.
  registerCleanup(() => runtime.closeNotificationDismissals())
  registerCleanup(() => runtime.releaseUsageLimitStalls())
  // Stop recovery retries before final profile flush.
  registerCleanup(() => runtime.stopLegacyWorkerTerminalRecovery())
}
