import { readNetworkProxySettings } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import { configuredProxyRoute } from './configured-proxy-route'
import { getMainHttpClient } from './http-client'

export const mainSessionFetch: typeof globalThis.fetch = async (input, init) => {
  if (input instanceof Request) {
    throw new TypeError('mainSessionFetch takes a URL, not a Request')
  }
  const client = getMainHttpClient()
  const options: RequestInit = { ...init, credentials: 'omit', cache: 'no-store' }
  const url = new URL(input)
  const route =
    client.appliesConfiguredProxy === false
      ? configuredProxyRoute(url, readNetworkProxySettings())
      : null
  if (!route) {
    return client.fetch(url.href, options)
  }
  if (route.kind === 'direct') {
    return globalThis.fetch(url, options)
  }
  if (route.kind === 'none' || !client.fetchThroughProxy) {
    throw new Error('Cannot apply the configured network proxy')
  }
  return client.fetchThroughProxy(
    { httpProxyUrl: route.proxies[0], httpProxyBypassRules: '' },
    url.href,
    options
  )
}
