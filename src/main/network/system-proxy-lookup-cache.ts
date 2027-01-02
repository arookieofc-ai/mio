import { defaultProxySession, type ProxySession } from './electron-default-proxy-session'
import { onProxySessionReadinessChanged } from './proxy-session-readiness-listeners'
import { getProxySessionApplicationReadiness } from './proxy-settings'

// Coalesce concurrent native lookups and session-readiness waits per session so stalled calls cannot pile up reactions.
const inFlightSystemProxyLookups = new WeakMap<ProxySession, Map<string, Promise<string>>>()
const inFlightProxySessionReadiness = new WeakMap<ProxySession, Promise<boolean>>()

export function safeDefaultProxySession(): ProxySession | null {
  try {
    return defaultProxySession()
  } catch {
    return null
  }
}

// Evict stale or stalled entries whenever session proxy settings transition so recovery can re-probe cleanly.
onProxySessionReadinessChanged((proxySession) => {
  inFlightSystemProxyLookups.delete(proxySession)
  inFlightProxySessionReadiness.delete(proxySession)
})

export function coalescedResolveProxy(
  proxySession: ProxySession,
  targetUrl: string
): Promise<string> {
  let byUrl = inFlightSystemProxyLookups.get(proxySession)
  if (!byUrl) {
    byUrl = new Map()
    inFlightSystemProxyLookups.set(proxySession, byUrl)
  }
  const existing = byUrl.get(targetUrl)
  if (existing) {
    return existing
  }
  let raw: Promise<string>
  try {
    raw = Promise.resolve(proxySession.resolveProxy(targetUrl))
  } catch (error) {
    return Promise.reject(error)
  }
  const pending = clearOnSettlement(raw, () => {
    if (byUrl.get(targetUrl) === pending) {
      byUrl.delete(targetUrl)
    }
  })
  byUrl.set(targetUrl, pending)
  return pending
}

export function coalescedProxySessionReadiness(
  proxySession: ProxySession
): boolean | Promise<boolean> {
  const existing = inFlightProxySessionReadiness.get(proxySession)
  if (existing) {
    return existing
  }
  const readiness = getProxySessionApplicationReadiness(proxySession)
  if (typeof readiness === 'boolean') {
    return readiness
  }
  const pending = clearOnSettlement(readiness, () => {
    if (inFlightProxySessionReadiness.get(proxySession) === pending) {
      inFlightProxySessionReadiness.delete(proxySession)
    }
  })
  inFlightProxySessionReadiness.set(proxySession, pending)
  return pending
}

function clearOnSettlement<T>(promise: Promise<T>, clear: () => void): Promise<T> {
  return promise.then(
    (value) => {
      clear()
      return value
    },
    (error) => {
      clear()
      throw error
    }
  )
}
