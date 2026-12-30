import type { BackendCoreHost } from './core-runtime'
import type { BackendServiceCleanup } from './service-composition'
import type { Store } from '../persistence/loading-store/store'
import type { AgentHookServer } from '../agent-hooks/server/agent-hook-server'
import { bindMiodStopTerminalAdmission } from '../miod/host-lifecycle/managed-stop/miod-stop-terminal-admission'
import { startMiodDesktopPushService } from '../miod/host-runtime/miod-desktop-push'
import {
  miodSchedulersKeepHostBusy,
  startMiodSchedulers
} from '../miod/host-runtime/miod-schedulers'
import type { MiodRelay } from '../miod/miod-relay'
import type { MioAccountService } from '../mio-profiles/mio-account-service'
import { worktreeRemovalLifetime } from '../workspaces/removal/worktree-removal-lifetime'
import { scheduleRebootRecovery } from '../startup/pty-startup/reboot-recovery'
import type { MioRuntimeService } from '../runtime/mio-runtime'
import { createMiodRuntimeRpcServer } from '../miod/host-runtime/miod-runtime-rpc'
import {
  publishMiodRuntimeGraph,
  registerMiodRuntimeShutdownSteps,
  startMiodManagedRuntimeReleases
} from '../miod/host-runtime/miod-runtime-attachments'
import { resolveMiodBindHost } from '../../shared/remote-runtime/miod-lifecycle/miod-bind-address'
import type { beginMiodIdleExit } from '../miod/host-lifecycle/idle-exit/miod-managed-idle-exit-host'

type RuntimeRpc = Awaited<ReturnType<typeof createMiodRuntimeRpcServer>>
type UsageClients = Parameters<typeof startMiodSchedulers>[2]
type PairedEnvironments = { bindRpc(rpc: RuntimeRpc): void }
type RuntimeConnector = { connect(): void }
type Timing = (label: string, operation: () => Promise<void>) => Promise<void>
type RuntimeRpcActivationContext = {
  runtime: MioRuntimeService
  store: Store
  agentHookServer: AgentHookServer
  registerCleanup: (cleanup: BackendServiceCleanup) => void
  runtimeUserDataPath: string
  options: BackendCoreHost['options']
  isolated: boolean
  pairedEnvironments: PairedEnvironments
  timed: Timing
  getDaemonProvider: () => Parameters<typeof scheduleRebootRecovery>[3]
  relay: MiodRelay
  account: MioAccountService
  usageClients: UsageClients
  connector: RuntimeConnector
  desktopLauncherChannel: boolean
}

type ReadinessCompletionContext = {
  isolated: boolean
  chatJournal: { serving(runtime: MioRuntimeService): void }
  runtime: MioRuntimeService
  rpc: RuntimeRpc
  profileStore: Store
  agentHookServer: AgentHookServer
  registerCleanup: (cleanup: BackendServiceCleanup) => void
  idleExitStartup: Pick<ReturnType<typeof beginMiodIdleExit>, 'start'>
  reportStartupTiming(): void
  managedAgentHooks: { readinessPublished(): void }
}

export async function completeRuntimeReadiness(context: ReadinessCompletionContext): Promise<void> {
  const {
    isolated,
    chatJournal,
    runtime,
    rpc,
    profileStore,
    agentHookServer,
    registerCleanup,
    idleExitStartup,
    reportStartupTiming,
    managedAgentHooks
  } = context
  if (!isolated) {
    chatJournal.serving(runtime)
  }
  await startMiodManagedRuntimeReleases(runtime)
  reportStartupTiming()
  managedAgentHooks.readinessPublished()
  if (!isolated) {
    await idleExitStartup.start({
      rpc,
      agentStates: () => agentHookServer.getStatusSnapshot(),
      hasStagedMigration: () => profileStore.hasStagedMiodMigrationCatalog(),
      automationsBusy: () => miodSchedulersKeepHostBusy(runtime, profileStore),
      emulatorsBusy: async () =>
        (await runtime.getEmulatorBridge()?.hasLiveManagedSessions()) ?? false,
      registerCleanup
    })
  }
}

export async function activateRuntimeRpcServices(
  context: RuntimeRpcActivationContext
): Promise<{ rpc: RuntimeRpc; localDesktopDeviceId: string | null; bindHost: string }> {
  const {
    runtime,
    store,
    agentHookServer,
    registerCleanup,
    runtimeUserDataPath,
    options,
    isolated,
    pairedEnvironments,
    timed,
    getDaemonProvider,
    relay,
    account,
    usageClients,
    connector,
    desktopLauncherChannel
  } = context

  if (!isolated) {
    runtime.rehydrateClientHostedBrowserPages()
    registerMiodRuntimeShutdownSteps(runtime, registerCleanup)
    await publishMiodRuntimeGraph(runtime)
  }
  const bindHost = isolated ? '127.0.0.1' : resolveMiodBindHost(options.bind)
  bindMiodStopTerminalAdmission(runtime.terminalUpdateAdmission)
  const rpc = await createMiodRuntimeRpcServer(runtime, runtimeUserDataPath, options, bindHost)
  pairedEnvironments.bindRpc(rpc)
  runtime.setAgentSenderPeerKey(() => rpc.getE2EEPublicKey())
  registerCleanup(() => rpc.stop())
  await timed('rpc', () => rpc.start())

  if (!isolated) {
    void scheduleRebootRecovery(runtime, store, agentHookServer, getDaemonProvider())
    const { activateReversePeerHost } =
      await import('../ipc/runtime-environments/full-duplex/reverse-peer-connection-lifecycle')
    activateReversePeerHost({ rpc, runtime, userDataPath: runtimeUserDataPath, registerCleanup })
    worktreeRemovalLifetime.resume(() => runtime.finishInterruptedWorktreeRemovals())
  }
  startMiodSchedulers(runtime, store, usageClients, registerCleanup)
  connector.connect()
  if (!isolated) {
    relay.start(rpc)
  }
  let localDesktopDeviceId: string | null = null
  if (desktopLauncherChannel && !isolated) {
    const { installMiodDesktopMobilePairing } =
      await import('../miod/host-runtime/miod-desktop-mobile-pairing')
    registerCleanup(
      installMiodDesktopMobilePairing(rpc, {
        relay,
        account,
        getLocalDesktopDeviceId: () => localDesktopDeviceId
      })
    )
  }
  startMiodDesktopPushService(runtime, rpc)
  return { rpc, localDesktopDeviceId, bindHost }
}
