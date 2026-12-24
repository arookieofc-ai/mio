import {
  isReversePeerFrame,
  parseReversePeerResponseFrame
} from '../../../../shared/remote-runtime/full-duplex/peer-full-duplex-protocol'
import { isNonNullObject as isRecord } from '../../../../shared/validation/is-record'
import type { RpcContext, RpcRequest } from '../core'
import type { AuthenticatedMobileSocket } from '../mobile/mobile-socket-types'
import type { DeviceEntry } from '../server/pairing/device-entry'
import type { DeviceRegistry } from '../server/pairing/device-registry'
import { reversePeerConnectionRegistry } from './reverse-peer-registry'

export function reversePeerRpcContext(
  device: DeviceEntry,
  authenticatedSocket: AuthenticatedMobileSocket | undefined,
  userDataPath: string
): RpcContext['reversePeer'] {
  if (device.scope !== 'runtime' || !authenticatedSocket) {
    return undefined
  }
  return {
    bidirectional: device.bidirectional === true,
    deviceId: device.deviceId,
    userDataPath,
    socket: authenticatedSocket
  }
}

export function parseRawWebSocketJson(
  rawMessage: string
): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(rawMessage) }
  } catch {
    return { ok: false }
  }
}

export function decodeWebSocketRpcRequest(
  rawMessage: string,
  authenticatedSocket: AuthenticatedMobileSocket | undefined,
  deviceRegistry: DeviceRegistry | null,
  onBadRequest: (id: string, message: string) => void
): RpcRequest | null {
  const parsed = parseRawWebSocketJson(rawMessage)
  if (!parsed.ok) {
    onBadRequest('unknown', 'Invalid JSON request')
    return null
  }
  if (handleReversePeerWebSocketFrame(parsed.value, authenticatedSocket, deviceRegistry)) {
    return null
  }
  if (!isRecord(parsed.value)) {
    onBadRequest('unknown', 'Invalid JSON request')
    return null
  }
  if (typeof parsed.value.id !== 'string' || parsed.value.id.length === 0) {
    onBadRequest('unknown', 'Missing request id')
    return null
  }
  if (typeof parsed.value.method !== 'string' || parsed.value.method.length === 0) {
    onBadRequest(parsed.value.id, 'Missing RPC method')
    return null
  }
  return {
    ...parsed.value,
    id: parsed.value.id,
    method: parsed.value.method,
    authToken: typeof parsed.value.authToken === 'string' ? parsed.value.authToken : ''
  }
}

/** Returns true when `parsedRaw` is a reverse-peer frame and has been consumed (or rejected). */
export function handleReversePeerWebSocketFrame(
  parsedRaw: unknown,
  authenticatedSocket: AuthenticatedMobileSocket | undefined,
  deviceRegistry: DeviceRegistry | null
): boolean {
  if (!isReversePeerFrame(parsedRaw)) {
    return false
  }
  const device = authenticatedSocket
    ? deviceRegistry?.resolveAuthenticatedPrincipal(authenticatedSocket.device)
    : null
  if (!device || device.scope !== 'runtime' || !device.bidirectional) {
    return true
  }
  const reverseResponse = parseReversePeerResponseFrame(parsedRaw)
  if (reverseResponse) {
    reversePeerConnectionRegistry.handleReverseResponse(
      authenticatedSocket?.connectionId,
      reverseResponse
    )
  }
  return true
}
