import {
  buildConfiguredProxyEnv,
  normalizeProxyUrl,
  type NetworkProxySettings
} from '../../shared/network/network-proxy'
import { fetchWithNodeEnvProxy } from './node-env-proxy-fetch'

export type HttpClientSessionCookieDetails = {
  url: string
  name?: string
  value?: string
  domain?: string
  path?: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict'
}

export type HttpClientSession = {
  fetch(input: string, init?: RequestInit): Promise<Response>
  clearStorageData(options: {
    origin?: string
    storages?: (
      | 'cookies'
      | 'cachestorage'
      | 'filesystem'
      | 'indexdb'
      | 'localstorage'
      | 'serviceworkers'
      | 'shadercache'
    )[]
  }): Promise<void>
  setProxy(config: {
    mode?: 'direct' | 'auto_detect' | 'pac_script' | 'fixed_servers' | 'system'
    proxyRules?: string
    proxyBypassRules?: string
  }): Promise<void>
  closeAllConnections(): Promise<void>
  resolveProxy(url: string): Promise<string>
  cookies: {
    set(details: HttpClientSessionCookieDetails): Promise<void>
  }
}

/** Desktop uses Chromium session/proxy state and user agent; headless hosts use Node/environment defaults.
 * Callers must consume or cancel response bodies: unread undici bodies can crash the process. */

export type MainHttpClient = {
  fetch(url: string, init?: RequestInit): Promise<Response>
  /** True when `fetch()` applies app-configured `networkProxySettings` (desktop Chromium session). */
  appliesConfiguredProxy?: boolean
  /** Route one request through `proxy` instead of the app-wide/environment proxy policy. */
  fetchThroughProxy?(
    proxy: NetworkProxySettings,
    url: string,
    init?: RequestInit
  ): Promise<Response>
  proxySession(): HttpClientSession | null
  partitionSession?(partition: string): HttpClientSession
}

async function fetchThroughNodeProxy(
  proxy: NetworkProxySettings,
  url: string,
  init?: RequestInit
): Promise<Response> {
  const normalized = normalizeProxyUrl(proxy.httpProxyUrl)
  if (!normalized.ok || !normalized.value) {
    throw new Error('Proxy settings are invalid')
  }
  const proxyUrl = new URL(normalized.value)
  // Fail closed: node env proxy fetch only tunnels HTTP/HTTPS proxies; never fall back to direct fetch for SOCKS etc.
  if (proxyUrl.protocol !== 'http:' && proxyUrl.protocol !== 'https:') {
    throw new Error(`Unsupported proxy protocol for headless fetch: ${proxyUrl.protocol}`)
  }
  const port = proxyUrl.port ? Number(proxyUrl.port) : proxyUrl.protocol === 'https:' ? 443 : 80
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Proxy settings are invalid')
  }
  return fetchWithNodeEnvProxy(url, init, buildConfiguredProxyEnv(proxy))
}

const nodeHttpClient: MainHttpClient = {
  fetch: (url, init) => fetchWithNodeEnvProxy(url, init),
  appliesConfiguredProxy: false,
  fetchThroughProxy: fetchThroughNodeProxy,
  proxySession: () => null
}

let current: MainHttpClient = nodeHttpClient

export function setMainHttpClient(client: MainHttpClient | null): void {
  current = client ?? nodeHttpClient
}

export function getMainHttpClient(): MainHttpClient {
  return current
}

export function requirePartitionSession(
  partition: string,
  providerLabel: string
): HttpClientSession {
  const client = getMainHttpClient()
  if (!client.partitionSession) {
    throw new Error(
      `${providerLabel} usage from a session cookie needs the Mio desktop app and is not available on this server`
    )
  }
  return client.partitionSession(partition)
}
