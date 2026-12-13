import {
  RuntimeRpcEnvelopeSchema,
  type RuntimeRpcResponse,
  isKeepaliveFrame
} from '../rpc/runtime-rpc-envelope'
import { RemoteRuntimeClientError } from '../remote-runtime-client-error'
import {
  assertJsonTextStructureWithinLimits,
  type JsonTextStructureLimits
} from '../../json-stream/json-text-structure-limit'
import type {
  PairedE2EEAuthReply,
  PairedE2EEReadyVerdict
} from '../e2ee/paired-e2ee-client-handshake'

export const REMOTE_RUNTIME_JSON_STRUCTURE_LIMITS = {
  structuralTokens: 256 * 1024,
  nestingDepth: 64
} as const

// A workspace listing within the 4 MiB frame cap can exceed the request token limit.
const REMOTE_RUNTIME_REPLY_JSON_STRUCTURE_LIMITS = {
  ...REMOTE_RUNTIME_JSON_STRUCTURE_LIMITS,
  structuralTokens: 512 * 1024
} as const

function parseWithLimits(content: string, limits: JsonTextStructureLimits): unknown {
  assertJsonTextStructureWithinLimits(content, limits)
  const value: unknown = JSON.parse(content)
  return value
}

export function parseRemoteRuntimeJsonText(content: string): unknown {
  return parseWithLimits(content, REMOTE_RUNTIME_JSON_STRUCTURE_LIMITS)
}

export function parseRemoteRuntimeReplyText(content: string): unknown {
  return parseWithLimits(content, REMOTE_RUNTIME_REPLY_JSON_STRUCTURE_LIMITS)
}

export type ParsedRemoteRuntimeFrame =
  | { type: 'keepalive' }
  | { type: 'response'; response: RuntimeRpcResponse<unknown> }
  | { type: 'error'; error: RemoteRuntimeClientError }

export function remoteRuntimeUnavailableError(
  message = 'Remote Mio runtime closed the connection.'
): RemoteRuntimeClientError {
  return new RemoteRuntimeClientError('remote_runtime_unavailable', message)
}

export function remoteRuntimeTimeoutError(): RemoteRuntimeClientError {
  return new RemoteRuntimeClientError(
    'runtime_timeout',
    'Timed out waiting for the remote Mio runtime to respond.'
  )
}

export function invalidRemoteRuntimeResponseError(message: string): RemoteRuntimeClientError {
  return new RemoteRuntimeClientError('invalid_runtime_response', message)
}

export function remoteRuntimeReadyError(
  verdict: PairedE2EEReadyVerdict
): RemoteRuntimeClientError | null {
  if (verdict === 'accepted') {
    return null
  }
  return invalidRemoteRuntimeResponseError(
    verdict === 'invalid'
      ? 'Remote Mio runtime returned an invalid E2EE handshake frame.'
      : 'Remote Mio runtime returned an unexpected E2EE handshake frame.'
  )
}

export function remoteRuntimeAuthReplyError(
  reply: PairedE2EEAuthReply
): RemoteRuntimeClientError | null {
  if (reply.kind === 'authenticated') {
    return null
  }
  if (reply.kind === 'invalid') {
    return invalidRemoteRuntimeResponseError(
      'Remote Mio runtime returned an invalid E2EE auth frame.'
    )
  }
  return new RemoteRuntimeClientError(
    reply.errorCode === 'unauthorized' ? 'unauthorized' : 'invalid_runtime_response',
    'Remote Mio runtime rejected the pairing token.'
  )
}

export function parseRemoteRuntimeRpcFrame(plaintext: string): ParsedRemoteRuntimeFrame {
  let raw: unknown
  try {
    raw = parseRemoteRuntimeReplyText(plaintext)
  } catch {
    return {
      type: 'error',
      error: invalidRemoteRuntimeResponseError(
        'Remote Mio runtime returned an invalid response frame.'
      )
    }
  }
  if (isKeepaliveFrame(raw)) {
    return { type: 'keepalive' }
  }
  const parsed = RuntimeRpcEnvelopeSchema.safeParse(raw)
  if (!parsed.success || '_keepalive' in parsed.data) {
    return {
      type: 'error',
      error: invalidRemoteRuntimeResponseError(
        'Remote Mio runtime returned an invalid response frame.'
      )
    }
  }
  return { type: 'response', response: parsed.data as RuntimeRpcResponse<unknown> }
}
