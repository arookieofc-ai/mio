import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as z from 'zod'
import { isNonNullObject as isRecord } from '../../../../shared/validation/is-record'
import type { MioRuntimeService } from '../../mio-runtime'
import { RpcDispatcher } from '../dispatcher'
import { defineMethod, defineStreamingMethod, type RpcRequest } from '../core'
import { PEER_REVERSE_RPC_METHODS } from '../methods/runtime-environments/peer-reverse-rpc-methods'
import { WebSocketTransport } from '../transports/websocket/ws-transport'
import { MobileSocketWiring } from '../mobile/mobile-socket-wiring'
import { DeviceRegistry } from '../server/pairing/device-registry'
import { loadOrCreateE2EEKeypair } from '../server/pairing/e2ee-keypair'
import { RuntimeBinaryMessageRouter } from '../server/runtime-binary-message-router'
import {
  decodePairingOffer,
  encodePairingOffer
} from '../../../../shared/remote-runtime/pairing/pairing'
import { PAIRING_OFFER_VERSION } from '../../../../shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { pairedRuntimeConnectionFromOffer } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { RemoteRuntimeSharedControlConnection } from '../../../../shared/remote-runtime/control/remote-runtime-shared-control-connection'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import {
  isReversePeerFrame,
  parseReversePeerResponseFrame,
  PEER_REGISTER_REVERSE_METHOD,
  PEER_UNREGISTER_REVERSE_METHOD,
  type PeerRegisterReverseResult
} from '../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import { isPeerMuxBinaryFrame } from '../../../../shared/remote-runtime/full-duplex/peer-mux-binary-frame'
import {
  ClientReversePeerController,
  setLocalReversePeerHost
} from '../../../ipc/runtime-environments/full-duplex/client-reverse-peer-dispatcher'
import { reversePeerConnectionRegistry } from './reverse-peer-registry'
import {
  listEnvironments,
  setEnvironmentAllowReversePeer
} from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { useInlineEnvironmentStoreForCli } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-execution'
import { isReversePeerRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  decodeTerminalStreamFrame,
  encodeTerminalStreamFrame,
  TerminalStreamOpcode
} from '../../../../shared/terminal/stream/terminal-stream-protocol'

function createStubRuntime(runtimeId: string, machineName: string): MioRuntimeService {
  const stub = {
    getRuntimeId: () => runtimeId,
    readMachineName: () => machineName,
    getStatus: () => ({
      runtimeId,
      machineName,
      capabilities: []
    }),
    getSubscriptionRegistrationVersion: () => 1,
    cleanupSubscriptionsForConnection: () => {},
    onClientDisconnected: () => {},
    configureNotificationDismissalStore: () => {},
    setPairedWorkspaceContextSource: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub implements every MioRuntimeService member used by RpcDispatcher in this suite
  return stub as unknown as MioRuntimeService
}

async function startTestPeerServer(userDataPath: string, runtime: MioRuntimeService) {
  const deviceRegistry = new DeviceRegistry(userDataPath)
  const e2eeKeypair = loadOrCreateE2EEKeypair(userDataPath)
  const binaryRouter = new RuntimeBinaryMessageRouter()
  const dispatcher = new RpcDispatcher({
    runtime,
    methods: [
      defineMethod({
        name: 'status.get',
        permission: 'workspace',
        params: null,
        handler: () => runtime.getStatus()
      }),
      ...PEER_REVERSE_RPC_METHODS
    ]
  })
  const wsTransport = new WebSocketTransport({ host: '127.0.0.1', port: 0 })
  const wiring = new MobileSocketWiring({
    deviceRegistry,
    e2eeKeypair,
    onText: (socket, plaintext, reply, sendBinary) => {
      const parsed: unknown = JSON.parse(plaintext)
      const device = deviceRegistry.resolveAuthenticatedPrincipal(socket.device)
      if (isReversePeerFrame(parsed)) {
        if (!device || device.scope !== 'runtime' || !device.bidirectional) {
          return
        }
        const reverseResponse = parseReversePeerResponseFrame(parsed)
        if (reverseResponse) {
          reversePeerConnectionRegistry.handleReverseResponse(socket.connectionId, reverseResponse)
        }
        return
      }
      if (
        !device ||
        !isRecord(parsed) ||
        typeof parsed.id !== 'string' ||
        typeof parsed.method !== 'string'
      ) {
        return
      }
      const rpcRequest: RpcRequest = {
        ...parsed,
        id: parsed.id,
        method: parsed.method,
        authToken: typeof parsed.authToken === 'string' ? parsed.authToken : ''
      }
      void dispatcher.dispatchStreaming(rpcRequest, reply, {
        connectionId: socket.connectionId,
        clientId: device.deviceId,
        pairedDeviceId: device.deviceId,
        clientKind: device.scope,
        callerScope: { kind: 'runtime-paired', grants: [] },
        sendBinary,
        reversePeer:
          device.scope === 'runtime'
            ? {
                bidirectional: device.bidirectional === true,
                deviceId: device.deviceId,
                userDataPath,
                socket
              }
            : undefined
      })
    },
    onBinary: (socket, bytes) => {
      if (
        isPeerMuxBinaryFrame(bytes) &&
        reversePeerConnectionRegistry.handleReverseBinary(socket.connectionId, bytes)
      ) {
        return
      }
      binaryRouter.dispatch(socket.connectionId, bytes)
    },
    onClose: (socket) => {
      if (socket) {
        binaryRouter.deleteConnection(socket.connectionId)
        reversePeerConnectionRegistry.unregisterConnection(socket.connectionId)
      }
    }
  })
  const detach = wiring.attachTransport(wsTransport, () => ({ transport: 'direct' }))
  await wsTransport.start()
  const endpoint = `ws://127.0.0.1:${wsTransport.resolvedPort}`

  return {
    endpoint,
    wiring,
    createOffer(bidirectional: boolean): string {
      const device = deviceRegistry.addDevice(
        'Peer Test',
        'runtime',
        'network',
        [],
        bidirectional ? { bidirectional: true as const } : {}
      )
      return encodePairingOffer({
        v: PAIRING_OFFER_VERSION,
        endpoint,
        deviceToken: device.token,
        publicKeyB64: e2eeKeypair.publicKeyB64,
        pairedDeviceId: device.deviceId,
        scope: 'runtime',
        ...(device.bidirectional ? { bidirectional: true } : {})
      })
    },
    async stop() {
      detach()
      wiring.dispose()
      await wsTransport.stop()
      reversePeerConnectionRegistry.clear()
    }
  }
}

describe('full-duplex single-connection peer RPC', () => {
  useInlineEnvironmentStoreForCli()
  const tempDirs: string[] = []
  const stops: (() => Promise<void>)[] = []
  const connections: RemoteRuntimeSharedControlConnection[] = []

  afterEach(async () => {
    for (const connection of connections.splice(0)) {
      connection.close()
    }
    setLocalReversePeerHost(null)
    for (const stop of stops.splice(0)) {
      await stop()
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    tempDirs.push(dir)
    return dir
  }

  it('runs forward RPC, reverse RPC, and concurrent multiplexed binary streams over one E2EE WebSocket', async () => {
    const serverDir = makeTempDir('mio-full-duplex-server-')
    const clientDir = makeTempDir('mio-full-duplex-client-')
    const serverRuntime = createStubRuntime('server-runtime-a', 'Computer-A')
    const clientRuntime = createStubRuntime('client-runtime-b', 'Computer-B')

    const server = await startTestPeerServer(serverDir, serverRuntime)
    stops.push(() => server.stop())

    let terminalStreamAborted = false
    let tunnelStreamAborted = false

    const clientDispatcher = new RpcDispatcher({
      runtime: clientRuntime,
      methods: [
        defineMethod({
          name: 'status.get',
          permission: 'workspace',
          params: null,
          handler: () => clientRuntime.getStatus()
        }),
        defineMethod({
          name: 'test.echoFromB',
          permission: 'workspace',
          params: z.object({ text: z.string() }),
          handler: ({ text }) => ({ echoed: `from-B:${text}` })
        }),
        defineStreamingMethod({
          name: 'test.terminalMuxStream',
          permission: 'workspace',
          params: z.object({ streamId: z.number().int().positive() }),
          handler: async ({ streamId }, ctx, emit) => {
            emit({ type: 'ready', streamId })
            const unregister = ctx.registerBinaryStreamHandler!(streamId, (frame) => {
              const reply = encodeTerminalStreamFrame({
                opcode: TerminalStreamOpcode.Output,
                streamId,
                seq: frame.seq + 1,
                payload: new TextEncoder().encode(
                  `term-reply:${new TextDecoder().decode(frame.payload)}`
                )
              })
              ctx.sendBinary!(reply)
            })
            await new Promise<void>((resolve) => {
              ctx.signal?.addEventListener(
                'abort',
                () => {
                  terminalStreamAborted = true
                  unregister()
                  resolve()
                },
                { once: true }
              )
            })
          }
        }),
        defineStreamingMethod({
          name: 'test.rawBinaryTunnel',
          permission: 'workspace',
          params: null,
          handler: async (_params, ctx, emit) => {
            emit({ type: 'ready' })
            const unregister = ctx.registerBinaryMessageHandler!((bytes) => {
              const text = new TextDecoder().decode(bytes)
              ctx.sendBinary!(new TextEncoder().encode(`tunnel-reply:${text}`))
            })
            await new Promise<void>((resolve) => {
              ctx.signal?.addEventListener(
                'abort',
                () => {
                  tunnelStreamAborted = true
                  unregister()
                  resolve()
                },
                { once: true }
              )
            })
          }
        })
      ]
    })

    setLocalReversePeerHost({
      dispatcher: clientDispatcher,
      runtime: clientRuntime,
      userDataPath: clientDir,
      readMachineName: () => 'Computer-B',
      getPublicKeyB64: () => 'peer-b-pubkey-b64'
    })

    const offerUrl = server.createOffer(true)
    const offer = decodePairingOffer(offerUrl)
    expect(offer.bidirectional).toBe(true)

    let reverseAllowed = true
    let connectionRef: RemoteRuntimeSharedControlConnection | null = null
    const reverseController = new ClientReversePeerController({
      environmentId: 'env-server-a',
      isReverseAllowed: () => reverseAllowed,
      sendPayload: (payload) => connectionRef?.sendReversePayload(payload) ?? false,
      sendBinary: (bytes) => connectionRef?.sendReverseBinary(bytes) ?? false
    })

    const connection = new RemoteRuntimeSharedControlConnection(
      pairedRuntimeConnectionFromOffer(offer),
      {
        environmentId: 'env-server-a',
        clientCapabilities: ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES,
        onReverseText: (frame) => reverseController.handleReverseText(frame),
        onReverseBinary: (bytes) => reverseController.handleReverseBinary(bytes),
        onSocketReset: () => reverseController.abortAll()
      }
    )
    connectionRef = connection
    connections.push(connection)

    // 1. Forward direction (B -> A) works over the shared socket.
    const serverStatus = await connection.request<{ runtimeId: string }>(
      'status.get',
      undefined,
      10_000
    )
    expect(serverStatus.ok).toBe(true)
    if (serverStatus.ok) {
      expect(serverStatus.result.runtimeId).toBe('server-runtime-a')
    }

    // 2. Register B as a bidirectional reverse peer on A over the exact same socket.
    const registered = await connection.request<PeerRegisterReverseResult>(
      PEER_REGISTER_REVERSE_METHOD,
      {
        clientInstanceId: 'client-b-instance-001',
        machineName: 'Computer-B',
        runtimeId: 'client-runtime-b',
        peerPublicKeyB64: 'peer-b-pubkey-b64',
        capabilities: [...ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES]
      },
      10_000
    )
    expect(registered.ok).toBe(true)
    expect(registered.ok && registered.result.accepted).toBe(true)
    const reverseEnvId = registered.ok ? registered.result.environmentId! : ''
    expect(reverseEnvId).toBeTruthy()

    // Verify ONLY ONE WebSocket connection exists on Server A.
    expect(server.wiring.connectionCount).toBe(1)

    // Verify Server A persisted Computer-B as a reverse-peer environment.
    const serverEnvs = await listEnvironments(serverDir)
    const persistedPeer = serverEnvs.find((e) => e.id === reverseEnvId)
    expect(persistedPeer).toBeDefined()
    expect(persistedPeer!.name).toBe('Computer-B')
    expect(isReversePeerRuntimeEnvironment(persistedPeer!)).toBe(true)

    const session = reversePeerConnectionRegistry.getByEnvironmentId(reverseEnvId)
    expect(session).not.toBeNull()

    // 3. Reverse unary RPC (A -> B) over the exact same WebSocket.
    const echo = await session!.request<{ echoed: string }>(
      'test.echoFromB',
      { text: 'hello-from-A' },
      10_000
    )
    expect(echo.ok).toBe(true)
    if (echo.ok) {
      expect(echo.result.echoed).toBe('from-B:hello-from-A')
    }

    // 4. Two concurrent multiplexed binary streams (terminal stream + raw tunnel) with ZERO conflict.
    const terminalReplies: string[] = []
    let resolveTermReady!: () => void
    const termReady = new Promise<void>((r) => (resolveTermReady = r))
    let resolveTermBinary!: () => void
    const termBinaryReceived = new Promise<void>((r) => (resolveTermBinary = r))

    const termSub = await session!.subscribe('test.terminalMuxStream', { streamId: 7 }, 10_000, {
      onResponse: (resp) => {
        if (resp.ok) {
          resolveTermReady()
        }
      },
      onBinary: (bytes) => {
        const decoded = decodeTerminalStreamFrame(bytes)
        if (decoded) {
          terminalReplies.push(new TextDecoder().decode(decoded.payload))
          resolveTermBinary()
        }
      },
      onError: () => {}
    })

    const tunnelReplies: string[] = []
    let resolveTunnelReady!: () => void
    const tunnelReady = new Promise<void>((r) => (resolveTunnelReady = r))
    let resolveTunnelBinary!: () => void
    const tunnelBinaryReceived = new Promise<void>((r) => (resolveTunnelBinary = r))

    const tunnelSub = await session!.subscribe('test.rawBinaryTunnel', undefined, 10_000, {
      onResponse: (resp) => {
        if (resp.ok) {
          resolveTunnelReady()
        }
      },
      onBinary: (bytes) => {
        tunnelReplies.push(new TextDecoder().decode(bytes))
        resolveTunnelBinary()
      },
      onError: () => {}
    })

    await Promise.all([termReady, tunnelReady])

    // Send binary data on both concurrent channels simultaneously.
    expect(
      termSub.sendBinary(
        encodeTerminalStreamFrame({
          opcode: TerminalStreamOpcode.Input,
          streamId: 7,
          seq: 1,
          payload: new TextEncoder().encode('ls -la')
        })
      )
    ).toBe(true)
    expect(tunnelSub.sendBinary(new TextEncoder().encode('ping-tunnel'))).toBe(true)

    await Promise.all([termBinaryReceived, tunnelBinaryReceived])
    expect(terminalReplies).toEqual(['term-reply:ls -la'])
    expect(tunnelReplies).toEqual(['tunnel-reply:ping-tunnel'])
    expect(server.wiring.connectionCount).toBe(1)

    // Closing subscriptions aborts remote streaming handlers on B.
    termSub.close()
    tunnelSub.close()
    await vi.waitFor(() => {
      expect(terminalStreamAborted).toBe(true)
      expect(tunnelStreamAborted).toBe(true)
    })

    // 5. Security boundary: when B disables reverse access, reverse RPCs from A are refused.
    reverseAllowed = false
    const refused = await session!.request('test.echoFromB', { text: 'blocked' }, 10_000)
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(refused.error.code).toBe('unauthorized')
    }

    // Unregistering cleans up the live reverse session on Server A.
    const unreg = await connection.request<{ unregistered: boolean }>(
      PEER_UNREGISTER_REVERSE_METHOD,
      {},
      10_000
    )
    expect(unreg.ok && unreg.result.unregistered).toBe(true)
    expect(reversePeerConnectionRegistry.getByEnvironmentId(reverseEnvId)).toBeNull()

    // 6. Re-registration reuses the same persisted reverse-peer environment (no duplicates).
    reverseAllowed = true
    const reRegistered = await connection.request<PeerRegisterReverseResult>(
      PEER_REGISTER_REVERSE_METHOD,
      {
        clientInstanceId: 'client-b-instance-001',
        machineName: 'Computer-B',
        runtimeId: 'client-runtime-b',
        peerPublicKeyB64: 'peer-b-pubkey-b64'
      },
      10_000
    )
    expect(reRegistered.ok && reRegistered.result.environmentId).toBe(reverseEnvId)
    expect((await listEnvironments(serverDir)).length).toBe(1)

    // Verify allowReversePeer persists cleanly in sidecar.
    const updatedEnv = await setEnvironmentAllowReversePeer(serverDir, reverseEnvId, true)
    expect(updatedEnv.allowReversePeer).toBe(true)
    const clearedEnv = await setEnvironmentAllowReversePeer(serverDir, reverseEnvId, false)
    expect(clearedEnv.allowReversePeer).toBeUndefined()
  })

  it('refuses peer.registerReverse when the pairing grant was not created as bidirectional', async () => {
    const serverDir = makeTempDir('mio-full-duplex-unidir-server-')
    const serverRuntime = createStubRuntime('server-runtime-unidir', 'Computer-A')
    const server = await startTestPeerServer(serverDir, serverRuntime)
    stops.push(() => server.stop())

    const offerUrl = server.createOffer(false)
    const offer = decodePairingOffer(offerUrl)
    expect(offer.bidirectional).toBeUndefined()

    const connection = new RemoteRuntimeSharedControlConnection(
      pairedRuntimeConnectionFromOffer(offer),
      {
        environmentId: 'env-unidir',
        clientCapabilities: ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES
      }
    )
    connections.push(connection)

    const result = await connection.request<PeerRegisterReverseResult>(
      PEER_REGISTER_REVERSE_METHOD,
      {
        clientInstanceId: 'client-unidir-001',
        machineName: 'Unidir-Client',
        runtimeId: 'runtime-unidir-001'
      },
      10_000
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.result.accepted).toBe(false)
    }
    expect(await listEnvironments(serverDir)).toEqual([])
  })
})
