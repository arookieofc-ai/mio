import * as z from 'zod'
import { isNonNullObject as isRecord } from '../../validation/is-record'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { RuntimeRpcEnvelopeSchema, type RuntimeRpcResponse } from '../rpc/runtime-rpc-envelope'

export const PEER_REVERSE_DIRECTION = 'reverse' as const
export const PEER_REGISTER_REVERSE_METHOD = 'peer.registerReverse' as const
export const PEER_UNREGISTER_REVERSE_METHOD = 'peer.unregisterReverse' as const

export type PeerReverseRequestFrame = {
  _peerDir: typeof PEER_REVERSE_DIRECTION
  id: string
  method: string
  params?: unknown
  _muxChannel?: number
}

export type PeerReverseResponseFrame<TResult = unknown> = RuntimeRpcResponse<TResult> & {
  _peerDir: typeof PEER_REVERSE_DIRECTION
  _muxChannel?: number
}

export type PeerReverseAbortFrame = {
  _peerDir: typeof PEER_REVERSE_DIRECTION
  _peerAbort: true
  id: string
}

export type PeerReverseWireFrame =
  | PeerReverseRequestFrame
  | PeerReverseResponseFrame
  | PeerReverseAbortFrame

export const PeerRegisterReverseParamsSchema = lazyZodSchema(() =>
  z.object({
    clientInstanceId: z.string().min(1).max(256),
    machineName: z.string().min(1).max(256),
    runtimeId: z.string().min(1).max(256),
    peerPublicKeyB64: z.string().min(1).max(128).optional(),
    capabilities: z.array(z.string().min(1).max(128)).max(256).optional()
  })
)

export type PeerRegisterReverseParams = z.infer<typeof PeerRegisterReverseParamsSchema>

export type PeerRegisterReverseResult = {
  accepted: boolean
  environmentId?: string
  reason?: string
}

export const PeerUnregisterReverseParamsSchema = lazyZodSchema(() =>
  z.object({
    clientInstanceId: z.string().min(1).max(256).optional()
  })
)

export type PeerUnregisterReverseParams = z.infer<typeof PeerUnregisterReverseParamsSchema>

export function isReversePeerFrame(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && value._peerDir === PEER_REVERSE_DIRECTION
}

export function isReversePeerAbortFrame(value: unknown): value is PeerReverseAbortFrame {
  return (
    isReversePeerFrame(value) &&
    value._peerAbort === true &&
    typeof value.id === 'string' &&
    value.id.length > 0
  )
}

export function isReversePeerRequestFrame(value: unknown): value is PeerReverseRequestFrame {
  return (
    isReversePeerFrame(value) &&
    value._peerAbort !== true &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.method === 'string' &&
    value.method.length > 0 &&
    (value._muxChannel === undefined ||
      (typeof value._muxChannel === 'number' &&
        Number.isInteger(value._muxChannel) &&
        value._muxChannel >= 1))
  )
}

export function parseReversePeerResponseFrame(
  value: unknown
): PeerReverseResponseFrame<unknown> | null {
  if (!isReversePeerFrame(value) || 'method' in value || value._peerAbort === true) {
    return null
  }
  const parsed = RuntimeRpcEnvelopeSchema.safeParse(value)
  if (!parsed.success || '_keepalive' in parsed.data) {
    return null
  }
  const muxChannel =
    typeof value._muxChannel === 'number' &&
    Number.isInteger(value._muxChannel) &&
    value._muxChannel >= 1
      ? value._muxChannel
      : undefined
  const response: RuntimeRpcResponse<unknown> = parsed.data.ok
    ? {
        id: parsed.data.id,
        ok: true,
        result: parsed.data.result,
        _meta: parsed.data._meta
      }
    : {
        id: parsed.data.id,
        ok: false,
        error: parsed.data.error,
        ...(parsed.data._meta !== undefined ? { _meta: parsed.data._meta } : {})
      }
  return {
    ...response,
    _peerDir: PEER_REVERSE_DIRECTION,
    ...(muxChannel !== undefined ? { _muxChannel: muxChannel } : {})
  }
}

export function buildReversePeerRequestFrame(args: {
  id: string
  method: string
  params?: unknown
  muxChannel?: number
}): PeerReverseRequestFrame {
  return {
    _peerDir: PEER_REVERSE_DIRECTION,
    id: args.id,
    method: args.method,
    ...(args.params !== undefined ? { params: args.params } : {}),
    ...(args.muxChannel !== undefined ? { _muxChannel: args.muxChannel } : {})
  }
}

export function buildReversePeerResponseFrame<TResult>(
  response: RuntimeRpcResponse<TResult>,
  muxChannel?: number
): PeerReverseResponseFrame<TResult> {
  return {
    ...response,
    _peerDir: PEER_REVERSE_DIRECTION,
    ...(muxChannel !== undefined ? { _muxChannel: muxChannel } : {})
  }
}

export function buildReversePeerAbortFrame(id: string): PeerReverseAbortFrame {
  return {
    _peerDir: PEER_REVERSE_DIRECTION,
    _peerAbort: true,
    id
  }
}
