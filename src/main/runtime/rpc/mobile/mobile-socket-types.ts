// Shared socket payload, transport, and authenticated-session types for mobile RPC wiring.
import type { WebSocket } from 'ws'
import type { RuntimeCapability } from '../../../../shared/remote-runtime/protocol/protocol-version'
import type { RuntimeClientCapabilities } from '../callers/runtime-client-capabilities'
import type { NetworkSourceClass } from '../transports/websocket/source-admission/network-source-class'
import type { RpcBinarySender } from '../transports/rpc-binary-sender'
import type { E2EEAuthenticatedDevice } from '../server/mobile-e2ee-authenticated-device'

export type MobileSocketPayload = string | Uint8Array<ArrayBufferLike>

export type MobileSocketTransportMetadata =
  | { transport: 'direct'; sourceClass?: NetworkSourceClass }
  | {
      transport: 'relay'
      relayHostId: string
      relayDeviceId: string
      basisConnId: string
      credentialKind: 'invite' | 'resume'
    }

export type MobileSocketTransport = {
  onMessage(
    handler: (
      message: MobileSocketPayload,
      reply: (response: string) => void,
      ws: WebSocket
    ) => void
  ): void
  onConnectionClose(
    handler: (clientId: string | null, ws: WebSocket, hasOtherConnections: boolean) => void
  ): void
  setClientId(ws: WebSocket, clientId: string): void
  terminateClientConnections(clientId: string): number
}

export type AuthenticatedMobileSocket = {
  ws: WebSocket
  connectionId: string
  device: E2EEAuthenticatedDevice
  // Why: a device-key registration proves possession over this exact connection.
  transcriptHashB64: string | null
  clientCapabilities: readonly RuntimeCapability[]
  capabilitySource?: RuntimeClientCapabilities
  transport: MobileSocketTransportMetadata
  /** Send an encrypted text frame directly to this authenticated socket (used for reverse peer RPC). */
  sendText?: (plaintext: string, method?: string) => boolean
  /** Send an encrypted binary frame directly to this authenticated socket (used for reverse mux binary streams). */
  sendBinary?: RpcBinarySender
}
