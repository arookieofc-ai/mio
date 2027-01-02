import type { RpcResponse } from './rpc-wire-types'

export function isRpcResponse(value: unknown): value is RpcResponse {
  if (!value || typeof value !== 'object') {
    return false
  }
  if (!('id' in value) || typeof value.id !== 'string' || !('ok' in value)) {
    return false
  }
  if (value.ok === true) {
    return Object.hasOwn(value, 'result')
  }
  return (
    value.ok === false &&
    'error' in value &&
    typeof value.error === 'object' &&
    value.error !== null &&
    'code' in value.error &&
    typeof value.error.code === 'string' &&
    'message' in value.error &&
    typeof value.error.message === 'string'
  )
}
