import {
  normalizeProxyBypassRules,
  normalizeProxyUrl,
  type NetworkProxySettings
} from '../../shared/network/network-proxy'
import { matchesProxyBypassRules } from '../../shared/network/proxy-bypass-rules'
import { unbracketHost } from '../../shared/network/websocket/env-proxy-websocket-agent'

type ConfiguredProxyRoute =
  | { kind: 'direct' }
  | { kind: 'proxy'; proxies: [string] }
  | { kind: 'none' }

const RULE_SCHEME_PREFIX = /^([a-z][a-z0-9+.-]*):\/\//i

export function urlPort(url: URL): number {
  return url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
}

function isSupportedNodeProxyUrl(raw: string): boolean {
  const proxyUrl = new URL(raw)
  if (proxyUrl.protocol !== 'http:' && proxyUrl.protocol !== 'https:') {
    return false
  }
  const port = urlPort(proxyUrl)
  return Number.isInteger(port) && port >= 1 && port <= 65535
}

function matchesChromiumBypassRules(url: URL, rawRules: string | null | undefined): boolean {
  const normalized = normalizeProxyBypassRules(rawRules)
  if (!normalized) {
    return false
  }
  const scheme = url.protocol.slice(0, -1).toLowerCase()
  // Strip matching scheme prefixes after filtering so `http://host` matches any port on http, like Chromium.
  const applicable = normalized
    .split(';')
    .flatMap((rule) => {
      const match = RULE_SCHEME_PREFIX.exec(rule)
      if (!match) {
        return [rule]
      }
      return match[1]!.toLowerCase() === scheme ? [rule.slice(match[0].length)] : []
    })
    .filter(Boolean)
    .join(';')
  if (!applicable) {
    return false
  }
  return matchesProxyBypassRules(
    { host: unbracketHost(url.hostname), port: urlPort(url) },
    applicable,
    'chromium'
  )
}

/** Route for app-configured proxy settings on a headless/backend host without an Electron session. */
export function configuredProxyRoute(
  url: URL,
  settings: NetworkProxySettings | null | undefined
): ConfiguredProxyRoute | null {
  if (!settings?.httpProxyUrl?.trim()) {
    return null
  }
  const normalized = normalizeProxyUrl(settings.httpProxyUrl)
  if (!normalized.ok || !normalized.value) {
    return { kind: 'none' }
  }
  if (matchesChromiumBypassRules(url, settings.httpProxyBypassRules)) {
    return { kind: 'direct' }
  }
  if (!isSupportedNodeProxyUrl(normalized.value)) {
    return { kind: 'none' }
  }
  // Bypass rules are already evaluated above with Chromium semantics; omit them so Node's NO_PROXY never widens an exact host rule.
  return { kind: 'proxy', proxies: [normalized.value] }
}
