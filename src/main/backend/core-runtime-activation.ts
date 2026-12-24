import { join } from 'node:path'
import type { BackendCoreHost } from './core-runtime'
import type { MiodHandle } from '../miod/serve-startup/miod-start-contract'
import type { BackendCoreProfileShutdown } from './core-profile-shutdown'
import { prepareBackendDaemon } from './core-daemon-startup'
import { startRuntimeSettingsFile } from './settings-file-runtime-activation'
import { prepareWorktreeRemovalsForStore } from '../workspaces/removal/worktree-removal-records-load'
import { worktreeRemovalLifetime } from '../workspaces/removal/worktree-removal-lifetime'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  describeMiodBindExposure,
  resolveMiodBindHost
} from '../../shared/remote-runtime/miod-lifecycle/miod-bind-address'
import {
  desktopLauncherChannel,
  startMiodAgentSessionRecordStoreOpen,
  stopMiodStructuredAgentSessions
} from '../miod/host-lifecycle/miod-lifecycle'
import type { BackendServiceCleanup } from './service-composition'
import { bindMiodStopTerminalAdmission } from '../miod/host-lifecycle/managed-stop/miod-stop-terminal-admission'
import { beginMiodIdleExit } from '../miod/host-lifecycle/idle-exit/miod-managed-idle-exit-host'
import {
  changedAiVaultSearchSettings,
  type AiVaultSearchSettings
} from '../../shared/ai-vault/search/ai-vault-search-settings'
import { adoptWslHostLoginEnvironmentLogged } from '../miod/host-runtime/miod-wsl-host-login-environment'
import { createMiodStartupTiming } from '../miod/diagnostics/miod-startup-timing'
import { restoreMiodTerminalAuthority } from '../miod/host-runtime/miod-restored-terminal-authority'
import { scheduleRebootRecovery } from '../startup/pty-startup/reboot-recovery'
import { installMiodFeatureReadiness } from '../runtime/rpc/startup/miod-readiness'
import { installMiodConnectorHost } from '../miod/miod-mio-account'
import {
  attachMiodRuntimeServices,
  publishMiodRuntimeGraph,
  registerMiodRuntimeShutdownSteps,
  repairMiodDuplicatePtyPanes,
  startMiodHostSearchAndModels,
  startMiodManagedRuntimeReleases
} from '../miod/host-runtime/miod-runtime-attachments'

export async function activateBackendRuntime(
  host: BackendCoreHost,
  registerCleanup: (cleanup: BackendServiceCleanup) => void,
  profileShutdown: BackendCoreProfileShutdown,
  setObservabilityCleanup: (close: () => Promise<void>) => void
): Promise<Pick<MiodHandle, 'readiness'>> {
  const { options } = host
  const { time: timed, report: reportStartupTiming } = createMiodStartupTiming()
  // Overlap login-shell probing with imports and store startup.
  const loginEnvironment = adoptWslHostLoginEnvironmentLogged()
  const { ready: daemonStartup } = await prepareBackendDaemon(
    loginEnvironment,
    timed,
    registerCleanup
  )
  if (desktopLauncherChannel) {
    const { installMiodDesktopOwnerNoticeSurface } =
      await import('../miod/host-runtime/miod-desktop-owner-notice-surface')
    installMiodDesktopOwnerNoticeSurface()
  }
  const { getLocalPtyProvider } = await import('../ipc/pty/provider/registry')
  const { installMiodObservability } = await import('../miod/diagnostics/miod-observability')
  setObservabilityCleanup(installMiodObservability())
  const { ServeReadinessPublisher } = await import('../server/serve-readiness')
  const { servePublishMode } = await import('../server/serve-pairing-readiness')
  const { buildMiodServeReadiness } = await import('../miod/serve-startup/miod-serve-readiness')
  const { createMiodProfileStateStartup } =
    await import('../miod/profile-state/miod-profile-state-startup')
  const { daemonOwnsFreshPersistentPtys, getDaemonProvider } =
    await import('../daemon/providers/lifecycle/daemon-provider-state')
  const { resolveDaemonSessionScrollbackRows } =
    await import('../daemon/sessions/daemon-session-scrollback-window')
  const { collectMiodHealth } = await import('../miod/diagnostics/miod-health')
  const { agentHookServer } = await import('../agent-hooks/server/agent-hook-server')
  await import('../agent-hooks/installation/managed-agent-hook-controls')
  const { agentHookRuntimeDeps } = await import('../agent-hooks/runtime/agent-hook-runtime-deps')
  const { installHookStatusSessionTabsRepublish } =
    await import('../agent-hooks/runtime/hook-status-session-tabs-republish')
  const { startMiodAgentHookServer, startMiodManagedAgentHooks, stopMiodAgentListeners } =
    await import('../miod/host-runtime/miod-managed-agent-hooks')
  const { AgentStatusObservedPaneIdentities, AgentStatusObservedPaneIdentityCapture } =
    await import('../runtime/terminal/identity/agent-status-observed-pane-identity')

  const { disposeWatcherProcessAndWait } =
    await import('../ipc/filesystem/watcher-process/parcel-watcher-process')

  let uninstallHookStatusRepublish = (): void => {}
  let uninstallObservedStatusIdentity = (): void => {}
  // Cleanups run in reverse: RPC, then recovery and watchers, then the final flush; the daemon
  // disconnect, registered above, runs last.
  registerCleanup(() => stopMiodAgentListeners(agentHookServer))
  registerCleanup(() => uninstallHookStatusRepublish())
  registerCleanup(() => uninstallObservedStatusIdentity())
  registerCleanup(profileShutdown.finalize)
  registerCleanup(stopMiodStructuredAgentSessions)
  registerCleanup(() => disposeWatcherProcessAndWait())
  const { startMiodDesktopPushService } = await import('../miod/host-runtime/miod-desktop-push')

  const runtimeUserDataPath = getAppEnvironment().getPath('userData')
  const { startEventLoopDelayProbe } = await import('../diagnostics/event-loop-delay-probe')
  startEventLoopDelayProbe('miod', runtimeUserDataPath)
  await timed('cli-launcher', () => host.prepareCliLauncher()).catch((error: unknown) => {
    console.warn('[miod] Could not prepare the profile CLI launcher', error)
  })
  const idleExitStartup = beginMiodIdleExit(runtimeUserDataPath)
  const { applyMiodSessionScannerIdleTimeout } =
    await import('../miod/host-runtime/miod-session-scanner-idle')
  await applyMiodSessionScannerIdleTimeout()
  // Initialize sealing before Store load unseals protected settings.
  await timed('secret-store', () => host.prepareSecrets(runtimeUserDataPath))
  const { store: profileStore, authority: profileStateAuthority } = await timed('profile', () =>
    createMiodProfileStateStartup(runtimeUserDataPath, {
      desktopLauncher: desktopLauncherChannel,
      initializeHomeWorkspace: host.localDesktop
    })
  )
  profileShutdown.store = profileStore
  profileShutdown.settingsFileStore = profileStore
  // Apply settings.json before any window or client reads settings; a failure never blocks launch.
  await timed('settings-file', () => startRuntimeSettingsFile(profileStore, runtimeUserDataPath))
  const { setNetworkProxySettingsSource } =
    await import('../browser/network/execution-routes/browser-network-proxy-settings-source')
  setNetworkProxySettingsSource(() => profileStore.getSettings())
  registerCleanup(() => setNetworkProxySettingsSource(null))
  const { miodSchedulersKeepHostBusy, startMiodSchedulers } =
    await import('../miod/host-runtime/miod-schedulers')
  const { MioRuntimeService } = await import('../runtime/mio-runtime')
  const { createMiodRuntimeRpcServer } = await import('../miod/host-runtime/miod-runtime-rpc')
  const { registerHeadlessPtyRuntime } = await import('../ipc/pty/register-headless-runtime')
  const { installMiodUsageService } = await import('../miod/host-runtime/miod-usage-service')
  const usageClients = installMiodUsageService(profileStore, runtimeUserDataPath, registerCleanup)
  registerCleanup(() => worktreeRemovalLifetime.close())
  await timed('worktree-removals', () => prepareWorktreeRemovalsForStore(profileStore))
  const observedPaneIdentities = new AgentStatusObservedPaneIdentities()
  const observedStatusCapture = new AgentStatusObservedPaneIdentityCapture(observedPaneIdentities)
  uninstallObservedStatusIdentity = agentHookServer.subscribeEnrichedStatus((enriched) =>
    observedStatusCapture.observe(enriched)
  )
  // Subscribe before hooks start so early turns are counted.
  const { startMiodStats } = await import('../miod/host-runtime/miod-stats')
  const stats = startMiodStats(runtimeUserDataPath, agentHookServer, registerCleanup)
  let hookRuntime: InstanceType<typeof MioRuntimeService> | undefined
  await startMiodAgentHookServer(agentHookServer, {
    store: profileStore,
    localDesktop: host.localDesktop,
    userDataPath: runtimeUserDataPath,
    getRuntime: () => hookRuntime,
    registerCleanup
  })

  // Reconcile, daemon and runtime all consume this environment.
  await timed('login-env-wait', () => loginEnvironment)

  // Boots the chat writer during the daemon wait, after login env; restoration consumes this attempt.
  const chatJournal = await startMiodAgentSessionRecordStoreOpen(profileStore)

  // Install the daemon provider before PTY handlers can route their first call.
  await daemonStartup

  // Runtime constructor callbacks use this index only after it is installed.
  let sessionSearch: { apply(settings: AiVaultSearchSettings): void; dispose(): void } | null = null
  const { miodCodexAccountHomes } = await import('../miod/account-launch/miod-codex-account-homes')
  const codexAccountHomes = miodCodexAccountHomes(() => profileStore.getSettings(), registerCleanup)

  // Gates open where each phase finishes today; RPC starts after all of them.
  const featureReadiness = installMiodFeatureReadiness()
  const { createMiodAccountServices } = await import('../miod/account-launch/miod-account-services')
  const accountLaunch = createMiodAccountServices({
    store: profileStore,
    setClaudeStatusLineListener: (listener) =>
      agentHookServer.setClaudeStatusLineListener(listener),
    registerCleanup,
    clientCodexHomes: codexAccountHomes
  })
  const managedAgentHooks = startMiodManagedAgentHooks(
    profileStore,
    host.localDesktop ? accountLaunch?.hookHomes : undefined,
    registerCleanup
  )
  const { loadAgentSessionClaimSigner } =
    await import('../runtime/agent-session/ownership/agent-session-claim-identity')
  const { createMiodPairedEnvironmentOptions } =
    await import('../miod/host-runtime/miod-paired-environment-options')
  const pairedEnvironments = createMiodPairedEnvironmentOptions()
  const { recoverPendingSkillTransactionsLazy } =
    await import('../skills/transaction-state/lazy-skill-transaction-startup-recovery')
  const runtime = new MioRuntimeService(profileStore, stats, {
    localDesktop: host.localDesktop,
    legacyStructuredSessionTabIds: chatJournal.open.legacySessionTabIds,
    // Persistent signatures let restarted runtimes adopt PTYs owned before restart.
    agentSessionClaimSigner: loadAgentSessionClaimSigner(runtimeUserDataPath, runtimeUserDataPath),
    getAdditionalAiVaultCodexHomePaths: () => [
      ...codexAccountHomes.listSessionHomes(),
      ...(accountLaunch?.listCodexSessionHomes() ?? [])
    ],
    // WSL must retain desktop-pushed CODEX_HOME instead of host-selected resolvers.
    ...accountLaunch?.runtimeDeps,
    ...agentHookRuntimeDeps(agentHookServer, observedPaneIdentities, () =>
      profileStore.getSettings()
    ),
    // Resolve lazily because daemon swaps replace the provider after construction.
    getLocalProvider: () => getLocalPtyProvider(),
    ...pairedEnvironments.runtimeOptions,
    // Read current daemon ownership; failed/degraded launch cannot claim fresh PTY persistence.
    canRecoverPersistentLocalPtys: () => daemonOwnsFreshPersistentPtys(),
    // Skill journals (install, removal, placement, delete) live under `<userData>/skill-installs`.
    skillTransactionRecovery: recoverPendingSkillTransactionsLazy(
      join(runtimeUserDataPath, 'skill-installs')
    ),
    // Node hosts cannot promote into desktop windows; override the constructor’s openable default.
    getDesktopWindowStatus: () => 'blocked',
    // No renderer reveals from this model; it keeps the daemon's live window, which deeper snapshot reads ask first.
    headlessTerminalScrollbackRows: resolveDaemonSessionScrollbackRows(),
    // Unchanged settings would reconstruct a healthy search index; deduplicate before apply.
    applySessionSearchSettings: (before, after) => {
      const next = changedAiVaultSearchSettings(before, after)
      if (next) {
        sessionSearch?.apply(next)
      }
    }
  })
  hookRuntime = runtime
  profileShutdown.paneGrids = runtime
  profileShutdown.paintLedger = runtime
  runtime.beginStructuredAgentSessionStartupOpen(chatJournal.maintenanceAfter, chatJournal.open)
  // The CLI hooks notice reaches whichever paired window shows the terminal.
  const { bindFirstCliLaunch } =
    await import('../agent-hooks/installation/first-cli-launch-hook-notice')
  bindFirstCliLaunch({ store: profileStore, sendToPty: runtime.sendAgentHookNotice })
  const relay = await attachMiodRuntimeServices({
    runtime,
    store: profileStore,
    registerCleanup,
    attachAccounts: () => accountLaunch?.attachToRuntime(runtime)
  })
  // Restore prior desktop-pushed account selection before automations or CLI launches.
  const { restoreMiodHostAccountLaunchEnv } =
    await import('../miod/account-launch/miod-host-account-launch-env-store')
  await restoreMiodHostAccountLaunchEnv(runtime, runtimeUserDataPath)
  featureReadiness.open('accounts')
  sessionSearch = await startMiodHostSearchAndModels(profileStore, runtimeUserDataPath)
  featureReadiness.open('sessionSearch')
  await repairMiodDuplicatePtyPanes(profileStore, runtime)

  // Status changes must republish session.tabs to paired clients.
  uninstallHookStatusRepublish = installHookStatusSessionTabsRepublish(
    agentHookServer,
    () => runtime
  )
  registerCleanup(runtime.attachAgentStatusStore(agentHookServer))

  // miod publishes the requested keep-awake verdict; the Tauri shell applies it and reports held state.
  const { MiodAgentAwakeService } = await import('../miod/miod-agent-awake')
  const agentAwake = new MiodAgentAwakeService(profileStore, agentHookServer)
  const detachAgentAwake = runtime.attachAgentAwakeService(agentAwake)
  agentAwake.start()
  registerCleanup(() => {
    detachAgentAwake()
    agentAwake.dispose()
  })

  // Headless registration threads Store into persistence; account homes prefer client then host selection.
  // WSL has no host selection and keeps the desktop-prepared environment.
  await registerHeadlessPtyRuntime(
    runtime,
    async (target, launchEnv, context) =>
      (await codexAccountHomes.selectLaunchHome(target, launchEnv, context)) ??
      (accountLaunch ? accountLaunch.prepareCodexHome(target, launchEnv, context) : null),
    () => profileStore.getSettings(),
    accountLaunch?.prepareClaudeAuth,
    profileStore,
    accountLaunch?.prepareCodexSessionResume
  )

  // Recover browser/orchestration authority before clients attach to the runtime graph.
  runtime.rehydrateClientHostedBrowserPages()

  await restoreMiodTerminalAuthority(runtime, timed, featureReadiness, getLocalPtyProvider)

  registerMiodRuntimeShutdownSteps(runtime, registerCleanup)

  // Recovery establishes terminal/dispatch identities before fencing observations.
  observedStatusCapture.attach(runtime)
  agentHookServer.setCliWriterExecutionMatcher(observedPaneIdentities, runtime)
  agentHookServer.setClaudePermissionHolds(runtime.terminalWorkerApprovals)
  await publishMiodRuntimeGraph(runtime)

  const connector = await installMiodConnectorHost(runtime, profileStore, registerCleanup)

  const bindHost = resolveMiodBindHost(options.bind)
  bindMiodStopTerminalAdmission(runtime.terminalUpdateAdmission)
  const rpc = await createMiodRuntimeRpcServer(runtime, runtimeUserDataPath, options, bindHost)
  pairedEnvironments.bindRpc(rpc)
  runtime.setAgentSenderPeerKey(() => rpc.getE2EEPublicKey())
  // Stop RPC before cleanup can tear down writers and runtime state.
  registerCleanup(() => rpc.stop())
  await timed('rpc', () => rpc.start())
  void scheduleRebootRecovery(runtime, profileStore, agentHookServer, getDaemonProvider())
  let localDesktopDeviceId: string | null = null
  if (desktopLauncherChannel) {
    const { installMiodDesktopMobilePairing } =
      await import('../miod/host-runtime/miod-desktop-mobile-pairing')
    registerCleanup(
      installMiodDesktopMobilePairing(rpc, {
        getLocalDesktopDeviceId: () => localDesktopDeviceId
      })
    )
  }
  worktreeRemovalLifetime.resume(() => runtime.finishInterruptedWorktreeRemovals())
  startMiodSchedulers(runtime, profileStore, usageClients, registerCleanup)
  connector.connect()
  relay.start(rpc)
  startMiodDesktopPushService(runtime, rpc)
  console.error(`[miod] ${describeMiodBindExposure(bindHost)}`)

  const readiness = await buildMiodServeReadiness({
    options,
    runtimeId: runtime.getRuntimeId(),
    rpc,
    collectHealth: () =>
      collectMiodHealth(
        getAppEnvironment().getVersion(),
        profileStateAuthority,
        idleExitStartup.previousIdleStop
      )
  })
  if (desktopLauncherChannel && readiness.pairing.available) {
    localDesktopDeviceId = readiness.pairing.deviceId
    rpc.setLocalDesktopDeviceId(localDesktopDeviceId)
  }

  await new ServeReadinessPublisher().publish(readiness, await servePublishMode(options))
  // Background chat-journal maintenance, CI-line watches and runtime release reclaim start once this host is serving.
  chatJournal.serving(runtime)
  await startMiodManagedRuntimeReleases(runtime)
  reportStartupTiming()
  managedAgentHooks.readinessPublished()

  await idleExitStartup.start({
    rpc,
    agentStates: () => agentHookServer.getStatusSnapshot(),
    hasStagedMigration: () => profileStore.hasStagedMiodMigrationCatalog(),
    automationsBusy: () => miodSchedulersKeepHostBusy(runtime, profileStore),
    emulatorsBusy: async () =>
      (await runtime.getEmulatorBridge()?.hasLiveManagedSessions()) ?? false,
    registerCleanup
  })
  return { readiness }
}
