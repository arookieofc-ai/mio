import { describe, expect, it } from 'vitest'
import {
  LARK_API_BASE_URL_ENV,
  LarkEndpointOverrideError,
  resolveLarkWsEndpointBaseUrl,
  validateLarkBaseUrlOverride
} from './lark-endpoint-overrides'

describe('Lark gateway endpoint selection', () => {
  it('keeps the proxy path for discovery and gives a dedicated WS gateway precedence', () => {
    const env = { MIO_LARK_API_BASE_URL: ' https://gateway.example.com/proxy/tenant/ ' }
    expect(resolveLarkWsEndpointBaseUrl('https://open.feishu.cn', undefined, env)).toBe(
      'https://gateway.example.com/proxy/tenant'
    )
    expect(
      resolveLarkWsEndpointBaseUrl('https://open.feishu.cn', undefined, {
        ...env,
        MIO_LARK_WS_ENDPOINT_BASE_URL: 'https://ws.example.com/path/'
      })
    ).toBe('https://ws.example.com/path')
  })

  it.each([
    'https:///gateway.example.com',
    'https://gateway.ex\tample.com',
    'https://user@gateway.example.com',
    'https://@gateway.example.com',
    'https://gateway.example.com/path?key=value',
    'https://gateway.example.com/path#fragment',
    'wss://gateway.example.com'
  ])('rejects ambiguous or unsafe gateway %j', (url) => {
    expect(() => validateLarkBaseUrlOverride(url, LARK_API_BASE_URL_ENV)).toThrow(
      LarkEndpointOverrideError
    )
  })
})
