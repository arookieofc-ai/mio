import { describe, expect, it } from 'vitest'
import { RuntimeRpcCallError } from '../../rpc/calls/runtime-rpc-result'
import { isBrowserPageDefinitivelyGone } from './client-hosted-browser-close-intent-replay'

function rpcFailure(code: string, data?: unknown): RuntimeRpcCallError {
  return new RuntimeRpcCallError({
    id: '1',
    ok: false,
    error: { code, message: 'failed', ...(data === undefined ? {} : { data }) }
  })
}

describe('isBrowserPageDefinitivelyGone', () => {
  it('settles only an unconfigured browser-unavailable close', () => {
    expect(
      isBrowserPageDefinitivelyGone(rpcFailure('browser_unavailable', { reason: 'unconfigured' }))
    ).toBe(true)
    expect(
      isBrowserPageDefinitivelyGone(
        rpcFailure('browser_unavailable', { reason: 'provider_unhealthy' })
      )
    ).toBe(false)
    expect(isBrowserPageDefinitivelyGone(rpcFailure('browser_unavailable'))).toBe(false)
  })

  it('still settles a page the runtime reports absent', () => {
    expect(isBrowserPageDefinitivelyGone(rpcFailure('browser_no_tab'))).toBe(true)
  })
})
