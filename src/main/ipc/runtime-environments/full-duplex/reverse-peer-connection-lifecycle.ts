import {
  PEER_REGISTER_REVERSE_METHOD,
  PEER_UNREGISTER_REVERSE_METHOD
} from '../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import {
  getPreferredPairedRuntimeConnection,
  isReversePeerRuntimeEnvironment
} from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  listEnvironments,
  resolveEnvironment
} from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import type { RemoteRuntimeSharedConnectionDiagnostics } from '../../../../shared/remote-runtime/control/remote-runtime-shared-control-types'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { reversePeerConnectionRegistry } from '../../../runtime/rpc/full-duplex/reverse-peer-registry'
import { isRuntimeEnvironmentManuallyDisconnected } from '../connectivity/runtime-environment-manual-disconnect'
import { publishRuntimeEnvironmentDiagnostics } from '../status/runtime-environment-diagnostics-broadcast'
import { getRuntimeEnvironmentTransportGeneration } from '../connections/runtime-environment-transport-generation'
import { pairedDesktopInstanceId } from '../connections/paired-desktop-instance-id'
import type { MioRuntimeService } from '../../../runtime/mio-runtime'
import type { MioRuntimeRpcServer } from '../../../runtime/rpc/server/runtime-rpc'
import { getLocalReversePeerHost, setLocalReversePeerHost } from './client-reverse-peer-dispatcher'
import type { PairedRuntimeConnection } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'

const REVERSE_REGISTER_TIMEOUT_MS = 15_000
const standingReversePeerEnvironments = new Set<string>()

export function isStandingReversePeerEnvironment(environmentId: string): boolean {
  return standingReversePeerEnvironments.has(environmentId)
}

export async function isReversePeerAllowedForEnvironment(environmentId: string): Promise<boolean> {
  const host = getLocalReversePeerHost()
  if (!host) {
    return standingReversePeerEnvironments.has(environmentId)
  }
  try {
    const env = await resolveEnvironment(host.userDataPath, environmentId)
    const allowed = env.allowReversePeer === true
    if (allowed) {
      standingReversePeerEnvironments.add(environmentId)
    } else {
      standingReversePeerEnvironments.delete(environmentId)
    }
    return allowed
  } catch {
    standingReversePeerEnvironments.delete(environmentId)
    return false
  }
}

export async function registerReversePeerIfEnabled(
  environmentId: string,
  request: (
    method: string,
    params: unknown,
    timeoutMs: number
  ) => Promise<RuntimeRpcResponse<unknown>>
): Promise<void> {
  const host = getLocalReversePeerHost()
  if (!host) {
    return
  }
  if (!(await isReversePeerAllowedForEnvironment(environmentId))) {
    return
  }
  try {
    const clientInstanceId = await pairedDesktopInstanceId(host.userDataPath)
    const peerPublicKeyB64 = host.getPublicKeyB64()
    await request(
      PEER_REGISTER_REVERSE_METHOD,
      {
        clientInstanceId,
        machineName: host.readMachineName(),
        runtimeId: host.runtime.getRuntimeId(),
        ...(peerPublicKeyB64 ? { peerPublicKeyB64 } : {}),
        capabilities: [...ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES]
      },
      REVERSE_REGISTER_TIMEOUT_MS
    )
  } catch (error) {
    console.warn('[runtime-environments] Failed to register reverse peer:', error)
  }
}

type ReversePeerConnectionHooks = {
  ensureConnection: (
    environmentId: string,
    pairedConnection: PairedRuntimeConnection
  ) => {
    isReady: () => boolean
    request: (
      method: string,
      params: unknown,
      timeoutMs: number
    ) => Promise<RuntimeRpcResponse<unknown>>
  }
  getActiveConnection: (environmentId: string) =>
    | {
        abortReverse: () => void
        isReady: () => boolean
        request: (
          method: string,
          params: unknown,
          timeoutMs: number
        ) => Promise<RuntimeRpcResponse<unknown>>
      }
    | undefined
  ensureStandingConnection: (
    environmentId: string,
    pairedConnection: PairedRuntimeConnection
  ) => void
  getOwnedStatusOwner: (environmentId: string) =>
    | {
        connectionChanged: (
          state: 'ready' | 'disconnected',
          diagnostics: RemoteRuntimeSharedConnectionDiagnostics
        ) => void
      }
    | undefined
  primeStatusOwner: (
    userDataPath: string,
    environmentId: string
  ) => Promise<{ refresh: (opts: { force: true }) => Promise<unknown> }>
}

let connectionHooks: ReversePeerConnectionHooks | null = null
let detachStatusBridge: (() => void) | null = null

export function bindReversePeerConnectionHooks(hooks: ReversePeerConnectionHooks): void {
  connectionHooks = hooks
  detachStatusBridge?.()
  detachStatusBridge = attachReversePeerStatusBridge(hooks)
}

export function syncReversePeerAccessState(
  userDataPath: string,
  environmentId: string,
  allowReversePeer: boolean
): Promise<void> {
  if (!connectionHooks) {
    return Promise.resolve()
  }
  return applyReversePeerAccessState({
    userDataPath,
    environmentId,
    allowReversePeer,
    ensureConnection: connectionHooks.ensureConnection,
    getActiveConnection: connectionHooks.getActiveConnection
  })
}

export function activateReversePeerHost(args: {
  rpc: MioRuntimeRpcServer
  runtime: MioRuntimeService
  userDataPath: string
  registerCleanup: (cleanup: () => void) => void
}): void {
  setLocalReversePeerHost({
    dispatcher: args.rpc.getDispatcher(),
    runtime: args.runtime,
    userDataPath: args.userDataPath,
    readMachineName: () => args.runtime.readMachineName(),
    getPublicKeyB64: () => args.rpc.getE2EEPublicKey()
  })
  args.registerCleanup(() => setLocalReversePeerHost(null))
  void startStandingReversePeerConnections(args.userDataPath)
}

export function startStandingReversePeerConnections(userDataPath: string): Promise<void> {
  if (!connectionHooks) {
    return Promise.resolve()
  }
  return connectStandingReversePeerEnvironments(
    userDataPath,
    connectionHooks.ensureStandingConnection
  )
}

export async function applyReversePeerAccessState(args: {
  userDataPath: string
  environmentId: string
  allowReversePeer: boolean
  ensureConnection: (
    environmentId: string,
    pairedConnection: PairedRuntimeConnection
  ) => {
    isReady: () => boolean
    request: (
      method: string,
      params: unknown,
      timeoutMs: number
    ) => Promise<RuntimeRpcResponse<unknown>>
  }
  getActiveConnection: (environmentId: string) =>
    | {
        abortReverse: () => void
        isReady: () => boolean
        request: (
          method: string,
          params: unknown,
          timeoutMs: number
        ) => Promise<RuntimeRpcResponse<unknown>>
      }
    | undefined
}): Promise<void> {
  const { userDataPath, environmentId, allowReversePeer } = args
  if (allowReversePeer) {
    standingReversePeerEnvironments.add(environmentId)
    const env = await resolveEnvironment(userDataPath, environmentId)
    if (isReversePeerRuntimeEnvironment(env) || isRuntimeEnvironmentManuallyDisconnected(env.id)) {
      return
    }
    const connection = args.ensureConnection(env.id, getPreferredPairedRuntimeConnection(env))
    if (connection.isReady()) {
      await registerReversePeerIfEnabled(env.id, (method, params, timeoutMs) =>
        connection.request(method, params, timeoutMs)
      )
    }
    return
  }
  standingReversePeerEnvironments.delete(environmentId)
  const active = args.getActiveConnection(environmentId)
  active?.abortReverse()
  if (active?.isReady()) {
    await active
      .request(PEER_UNREGISTER_REVERSE_METHOD, {}, REVERSE_REGISTER_TIMEOUT_MS)
      .catch(() => {})
  }
}

export async function connectStandingReversePeerEnvironments(
  userDataPath: string,
  ensureConnection: (environmentId: string, pairedConnection: PairedRuntimeConnection) => void
): Promise<void> {
  let environments: Awaited<ReturnType<typeof listEnvironments>>
  try {
    environments = await listEnvironments(userDataPath)
  } catch {
    return
  }
  for (const env of environments) {
    if (
      env.allowReversePeer === true &&
      !isReversePeerRuntimeEnvironment(env) &&
      !isRuntimeEnvironmentManuallyDisconnected(env.id)
    ) {
      standingReversePeerEnvironments.add(env.id)
      ensureConnection(env.id, getPreferredPairedRuntimeConnection(env))
    }
  }
}

export function attachReversePeerStatusBridge(hooks: {
  getOwnedStatusOwner: (environmentId: string) =>
    | {
        connectionChanged: (
          state: 'ready' | 'disconnected',
          diagnostics: RemoteRuntimeSharedConnectionDiagnostics
        ) => void
      }
    | undefined
  primeStatusOwner: (
    userDataPath: string,
    environmentId: string
  ) => Promise<{ refresh: (opts: { force: true }) => Promise<unknown> }>
}): () => void {
  return reversePeerConnectionRegistry.onSessionChanged((event) => {
    const transportGeneration = getRuntimeEnvironmentTransportGeneration(event.environmentId)
    const diagnostics: RemoteRuntimeSharedConnectionDiagnostics =
      event.connected && event.session
        ? {
            state: 'ready',
            pendingRequestCount: event.session.pendingRequestCount,
            subscriptionCount: event.session.subscriptionCount,
            reconnectAttempt: 0,
            lastConnectedAt: event.session.connectedAt,
            lastClose: null,
            lastError: null
          }
        : {
            state: 'closed',
            pendingRequestCount: 0,
            subscriptionCount: 0,
            reconnectAttempt: 0,
            lastConnectedAt: null,
            lastClose: null,
            lastError: 'Waiting for peer computer to connect.'
          }
    publishRuntimeEnvironmentDiagnostics({
      environmentId: event.environmentId,
      transportGeneration,
      diagnostics
    })
    const owned = hooks.getOwnedStatusOwner(event.environmentId)
    if (owned) {
      owned.connectionChanged(event.connected ? 'ready' : 'disconnected', diagnostics)
    } else if (event.connected && event.userDataPath) {
      void hooks
        .primeStatusOwner(event.userDataPath, event.environmentId)
        .then((owner) => owner.refresh({ force: true }))
        .catch(() => {})
    }
  })
}
