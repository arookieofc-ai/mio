import { advanceSshConnectionGeneration } from '../../ssh/connection/authority/ssh-connection-generation'
import { getSshProviderAuthority } from '../../ssh/connection/authority/ssh-provider-authority'
import type {
  SshConnectionState,
  SshManagedServerStatus
} from '../../../shared/remote-runtime/ssh/ssh-types'
import { isOwnedSshTargetId } from '../../../shared/execution-host/execution-host'
import { withTimeoutResult } from '../../../shared/concurrency/promise-timeout-fallback'
import { getManagedMiodFenceEnvironmentId } from '../../../shared/remote-runtime/ssh/managed-miod-ssh-owner'
import type { BackendServiceCleanup } from '../../backend/service-composition'
import type { Store } from '../../persistence/loading-store/store'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import { noteRuntimeEnvironmentConnectRequested } from '../../ipc/runtime-environments/pairing/runtime-environment-pairing-refusal-registry'
import { clearSshCredentialDeclined } from '../../ssh/authentication/ssh-credential-decline'
import { SshConnectionManager } from '../../ssh/connection/ssh-connection-manager'
import {
  clearSshUserDisconnected,
  markSshUserDisconnected
} from '../../ssh/connection/ssh-user-disconnect'
import {
  installSshRuntimeCredentialBridge,
  requestSshRuntimeCredential
} from '../../ssh/ssh-runtime-credential-bridge'
import { signInEndpoint } from '../../ssh/targets/ssh-target-identity'
import { SshConnectionStore } from '../../ssh/targets/ssh-connection-store'
import { installMiodSshPortForwards } from './miod-ssh-port-forwards'
import {
  connectRegisteredSshTarget,
  getSshTargetRegistryStore,
  setSshConnectionManagerResolver,
  setSshTargetMutations,
  setSshTargetRegistryHandlers,
  setSshTargetRegistryStore
} from '../../ssh/targets/ssh-target-registry'
import { isRuntimeOwnedSshTarget } from '../../ssh/targets/ssh-target-runtime-ownership'
import {
  assertSshMiodRemovable,
  connectSshMiod
} from '../../managed-server/lifecycle/miod-runtime-deployment'
import {
  closeMiodManagedTunnelsForTarget,
  shutdownMiodManagedTunnels
} from '../../managed-server/lifecycle/miod-managed-tunnel'
import {
  clearSshHostServerStatus,
  getSshHostServerStatus,
  setSshHostServerStatus
} from '../../ssh/host-server/ssh-host-server-status'

function withServerStatus(state: SshConnectionState): SshConnectionState {
  const managedServer = getSshHostServerStatus(state.targetId)
  if (state.status !== 'connected') {
    return state
  }
  return managedServer
    ? { ...state, managedServer }
    : { ...state, ...getSshProviderAuthority(state.targetId) }
}

function shouldPublishSshTargetState(sshStore: SshConnectionStore, targetId: string): boolean {
  const target = sshStore.getTarget(targetId)
  return !isOwnedSshTargetId(targetId) && !(target && isRuntimeOwnedSshTarget(target))
}

/** Wires headless SSH target persistence, transport management, and RPC credential bridging into miod. */
export function startMiodSshHost(args: {
  runtime: MioRuntimeService
  store: Store
  desktop?: boolean
  registerCleanup: (cleanup: BackendServiceCleanup) => void
}): void {
  if (getSshTargetRegistryStore()) {
    throw new Error('SSH host ownership is already registered')
  }

  const { runtime, store, registerCleanup } = args
  const sshStore = new SshConnectionStore(store)
  installSshRuntimeCredentialBridge(runtime, registerCleanup)

  const connectInFlight = new Map<
    string,
    { promise: Promise<SshConnectionState>; controller: AbortController }
  >()
  const removing = new Set<string>()
  const cancelConnect = (targetId: string): void => {
    connectInFlight.get(targetId)?.controller.abort()
    connectInFlight.delete(targetId)
    clearSshHostServerStatus(targetId)
  }
  let portForwards: ReturnType<typeof installMiodSshPortForwards> | null = null
  const manager = new SshConnectionManager({
    onStateChange: (targetId, state) => {
      if (!shouldPublishSshTargetState(sshStore, targetId)) {
        runtime.invalidateSshWorktreeScanCache(targetId)
        return
      }
      if (state.status === 'connected') {
        advanceSshConnectionGeneration(targetId)
      }
      runtime.notifySshStateChanged(targetId, withServerStatus(state))
      portForwards?.handleStateChange(targetId, state)
    },
    onCredentialRequest: (targetId, kind, detail, echo, signal) =>
      requestSshRuntimeCredential(targetId, kind, detail, echo, signal)
  })
  portForwards = installMiodSshPortForwards({
    runtime,
    sshStore,
    manager,
    shouldPublish: (targetId) => shouldPublishSshTargetState(sshStore, targetId)
  })

  setSshTargetRegistryStore(sshStore)
  setSshConnectionManagerResolver(() => manager)
  setSshTargetRegistryHandlers({
    connect: async (targetId, options) => {
      const target = sshStore.getTarget(targetId)
      if (!target || removing.has(targetId)) {
        throw new Error(`SSH target "${targetId}" not found`)
      }
      if (options?.automatic !== true) {
        clearSshCredentialDeclined(targetId)
        clearSshUserDisconnected(targetId)
        const managedEnvironmentId = getManagedMiodFenceEnvironmentId(target)
        if (managedEnvironmentId) {
          noteRuntimeEnvironmentConnectRequested(managedEnvironmentId)
        }
      }
      const existing = connectInFlight.get(targetId)
      if (existing) {
        return existing.promise
      }
      const controller = new AbortController()
      const { signal } = controller
      const promise = (async (): Promise<SshConnectionState> => {
        const connection = await manager.connect(target)
        signal.throwIfAborted()
        // Connection probes bypass this handler. Only a successful, still-current login can opt in.
        const desktopTarget = args.desktop && shouldPublishSshTargetState(sshStore, targetId)
        const current = desktopTarget && sshStore.getTarget(targetId)
        if (
          current &&
          current.resumeConnection !== true &&
          signInEndpoint(current) === signInEndpoint(target)
        ) {
          store.updateSshTarget(targetId, { resumeConnection: true })
        }
        if (!desktopTarget || (!target.miodFence && !options?.deployServer)) {
          clearSshHostServerStatus(targetId)
          runtime.notifySshStateChanged(targetId, withServerStatus(connection.getState()))
          return withServerStatus(connection.getState())
        }
        const publish = (status: SshManagedServerStatus): void => {
          if (!signal.aborted) {
            setSshHostServerStatus(targetId, status)
            runtime.notifySshStateChanged(targetId, withServerStatus(connection.getState()))
          }
        }
        const deployServer = options?.deployServer === true
        publish({ kind: 'setting-up', phase: deployServer ? 'deploying' : 'connecting' })
        const status = await connectSshMiod(target, connection, signal, publish, deployServer)
        signal.throwIfAborted()
        if (status) {
          publish(status)
        } else {
          clearSshHostServerStatus(targetId)
          runtime.notifySshStateChanged(targetId, withServerStatus(connection.getState()))
        }
        return withServerStatus(connection.getState())
      })()
      connectInFlight.set(targetId, { promise, controller })
      try {
        return await promise
      } finally {
        if (connectInFlight.get(targetId)?.promise === promise) {
          connectInFlight.delete(targetId)
        }
      }
    },
    getState: (targetId) => {
      const state = manager.getState(targetId)
      return state ? withServerStatus(state) : undefined
    },
    disconnect: async (targetId) => {
      markSshUserDisconnected(targetId)
      if (args.desktop && shouldPublishSshTargetState(sshStore, targetId)) {
        store.updateSshTarget(targetId, { resumeConnection: false })
      }
      clearSshCredentialDeclined(targetId)
      const pending = connectInFlight.get(targetId)
      if (pending && getSshHostServerStatus(targetId)?.kind === 'setting-up') {
        // Let the installer release its own lock over SSH before closing the transport.
        pending.controller.abort()
        await withTimeoutResult(pending.promise, 10_000)
      }
      cancelConnect(targetId)
      const hadConnection = manager.getConnection(targetId) !== undefined
      await Promise.all([manager.disconnect(targetId), closeMiodManagedTunnelsForTarget(targetId)])
      if (!hadConnection && shouldPublishSshTargetState(sshStore, targetId)) {
        runtime.notifySshStateChanged(targetId, {
          targetId,
          status: 'disconnected',
          error: null,
          reconnectAttempt: 0
        })
      }
    }
  })
  setSshTargetMutations({
    add: (target) => {
      const added = sshStore.addTarget({ ...target, source: 'manual' })
      const repoReadoptions = sshStore.lastRepoReadoptions
      sshStore.lastRepoReadoptions = []
      return { target: added, repoReadoptions }
    },
    update: (targetId, updates) => {
      if (connectInFlight.has(targetId) || removing.has(targetId)) {
        throw new Error('Wait for SSH connection setup to finish before editing the host.')
      }
      clearSshCredentialDeclined(targetId)
      return sshStore.updateTarget(targetId, { ...updates, source: 'manual' })
    },
    remove: async (targetId) => {
      if (removing.has(targetId)) {
        throw new Error('SSH host removal is already in progress.')
      }
      removing.add(targetId)
      try {
        const pending = connectInFlight.get(targetId)
        if (pending) {
          cancelConnect(targetId)
          await manager.disconnect(targetId)
          await pending.promise.catch(() => undefined)
        }
        await assertSshMiodRemovable(sshStore.getTarget(targetId))
        clearSshHostServerStatus(targetId)
        clearSshCredentialDeclined(targetId)
        clearSshUserDisconnected(targetId)
        await portForwards?.removeTarget(targetId)
        await closeMiodManagedTunnelsForTarget(targetId)
        await manager.disconnect(targetId)
        sshStore.removeTarget(targetId)
      } finally {
        removing.delete(targetId)
      }
    }
  })

  if (args.desktop) {
    const previous = new Set(store.getWorkspaceSession().activeConnectionIdsAtShutdown)
    for (const target of sshStore.listTargets()) {
      if (
        isOwnedSshTargetId(target.id) ||
        target.reconnectOnLaunch === false ||
        target.lastRequiredPassphrase ||
        !(target.resumeConnection ?? previous.has(target.id))
      ) {
        continue
      }
      // Desktop startup and local projects must never wait for a remote host.
      void connectRegisteredSshTarget(target.id, { automatic: true }).catch(() => {
        console.warn(`[ssh] Startup reconnect failed for ${target.id}`)
      })
    }
  }

  registerCleanup(async () => {
    const pending = Array.from(connectInFlight.values(), (entry) => entry.promise)
    for (const target of sshStore.listTargets()) {
      cancelConnect(target.id)
    }
    await shutdownMiodManagedTunnels()
    await portForwards?.cleanup()
    await manager.disconnectAll()
    await Promise.allSettled(pending)
    setSshConnectionManagerResolver(null)
    setSshTargetRegistryHandlers({ connect: null, getState: null, disconnect: null })
    setSshTargetMutations(null)
    setSshTargetRegistryStore(null)
  })
}
