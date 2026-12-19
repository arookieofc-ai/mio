import {
  getProxyBypassRulesFromEnvironment,
  getProxyUrlFromEnvironment,
  normalizeProxyBypassRules,
  normalizeProxyUrl,
  type NetworkProxySettings
} from '../../shared/network/network-proxy'
import {
  haveSameElectronProxyCredentials,
  separateElectronProxyCredentials,
  setElectronProxyCredentialsForSession,
  type ElectronProxyCredentials
} from './electron-proxy-credentials'
import { runBoundedProxyApplication } from './bounded-proxy-application'
import { notifyProxySessionReadinessChanged } from './proxy-session-readiness-listeners'
import { defaultProxySession, type ProxySession } from './electron-default-proxy-session'
import { resolveProxyPolicyWithoutSession, type ProxyApplyResult } from './proxy-policy-resolution'

const PROXY_PROBE_URL = 'https://api.anthropic.com/'

async function probeProxy(session: ProxySession, url: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      session.resolveProxy(url),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 3_000)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

type SessionProxyApplicationState = {
  appliedKey: string | null
  settledKey: string | null
  appliedResult: Extract<ProxyApplyResult, { source: 'settings' | 'env' }> | null
  credentials: ElectronProxyCredentials | null
  tail: Promise<unknown>
  readiness: 'ready' | 'pending' | 'failed'
  retired: boolean
}
let sessionProxyApplications = new WeakMap<ProxySession, SessionProxyApplicationState>()

function proxyMemoKey(result: ProxyApplyResult): string {
  return result.source === 'settings' || result.source === 'env'
    ? `${result.source}\0${result.proxyRules}\0${result.proxyBypassRules ?? ''}`
    : result.source
}

function getSessionProxyApplicationState(proxySession: ProxySession): SessionProxyApplicationState {
  let state = sessionProxyApplications.get(proxySession)
  if (!state) {
    state = {
      appliedKey: null,
      settledKey: null,
      appliedResult: null,
      credentials: null,
      tail: Promise.resolve(),
      readiness: 'ready',
      retired: false
    }
    sessionProxyApplications.set(proxySession, state)
  }
  return state
}

async function enqueueSessionProxyApplication(
  proxySession: ProxySession,
  apply: (state: SessionProxyApplicationState) => Promise<ProxyApplyResult>,
  allowRetired = false
): Promise<ProxyApplyResult> {
  const state = getSessionProxyApplicationState(proxySession)
  if (state.retired && !allowRetired) {
    throw new Error('Proxy session is retired')
  }
  const operation = state.tail
    .catch(() => {})
    .then(() => runBoundedProxyApplication(() => apply(state)))
  state.tail = operation
  state.readiness = 'pending'
  notifyProxySessionReadinessChanged(proxySession)
  const settle = (readiness: 'ready' | 'failed') => (): void => {
    if (state.tail === operation) {
      state.readiness = readiness
      notifyProxySessionReadinessChanged(proxySession)
    }
  }
  void operation.then(settle('ready'), settle('failed'))
  return operation
}

async function resolveAndApplySessionProxy(
  proxySession: ProxySession,
  state: SessionProxyApplicationState,
  settings: NetworkProxySettings,
  options: { env?: Record<string, string | undefined>; probeUrl?: string }
): Promise<ProxyApplyResult> {
  const env = options.env ?? process.env
  const configured = normalizeProxyUrl(settings.httpProxyUrl)
  if (configured.ok && configured.value) {
    const { proxyRules, credentials } = separateElectronProxyCredentials(configured.value)
    const bypassRules = normalizeProxyBypassRules(settings.httpProxyBypassRules)
    const result: ProxyApplyResult = {
      source: 'settings',
      proxyRules,
      ...(bypassRules ? { proxyBypassRules: bypassRules } : {})
    }
    return applySessionProxyResult(proxySession, state, result, credentials)
  }

  const envProxy = getProxyUrlFromEnvironment(env)
  if (envProxy.ok && envProxy.value) {
    const { proxyRules, credentials } = separateElectronProxyCredentials(envProxy.value)
    const bypassRules = normalizeProxyBypassRules(getProxyBypassRulesFromEnvironment(env))
    const result: Extract<ProxyApplyResult, { source: 'env' }> = {
      source: 'env',
      proxyRules,
      ...(bypassRules ? { proxyBypassRules: bypassRules } : {})
    }
    if (
      state.settledKey === proxyMemoKey(result) &&
      haveSameElectronProxyCredentials(state.credentials, credentials)
    ) {
      return result
    }
  }

  // Release our pin before probing or it would answer instead of system policy.
  await releaseSessionProxyPin(proxySession, state)
  const route = await probeProxy(proxySession, options.probeUrl ?? PROXY_PROBE_URL)
  // A stalled lookup leaves the session in system mode, where Chromium holds each request on it. An env proxy's precedence is unknown, so that stays closed.
  if (route === null && envProxy.ok && envProxy.value) {
    throw new Error('Proxy resolution timed out')
  }
  if (route !== 'DIRECT') {
    return { source: 'system' }
  }
  if (!envProxy.ok) {
    return { source: configured.ok ? 'invalid-env' : 'invalid-settings' }
  }
  if (!envProxy.value) {
    return { source: configured.ok ? 'none' : 'invalid-settings' }
  }

  const { proxyRules, credentials } = separateElectronProxyCredentials(envProxy.value)
  const bypassRules = normalizeProxyBypassRules(getProxyBypassRulesFromEnvironment(env))
  return applySessionProxyResult(
    proxySession,
    state,
    {
      source: 'env',
      proxyRules,
      ...(bypassRules ? { proxyBypassRules: bypassRules } : {})
    },
    credentials
  )
}

async function releaseSessionProxyPin(
  proxySession: ProxySession,
  state: SessionProxyApplicationState
): Promise<void> {
  if (state.appliedKey === null) {
    return
  }
  await proxySession.setProxy({ mode: 'system' })
  // Retain the pin marker until stale pooled connections close so retries cannot skip cleanup.
  state.settledKey = null
  state.credentials = null
  setElectronProxyCredentialsForSession(proxySession, null)
  await proxySession.closeAllConnections?.()
  state.appliedKey = null
  state.appliedResult = null
}

async function applySessionProxyResult(
  proxySession: ProxySession,
  state: SessionProxyApplicationState,
  result: Extract<ProxyApplyResult, { source: 'settings' | 'env' }>,
  credentials: ElectronProxyCredentials | null
): Promise<ProxyApplyResult> {
  const key = proxyMemoKey(result)
  if (
    state.settledKey === key &&
    haveSameElectronProxyCredentials(state.credentials, credentials)
  ) {
    return result
  }
  await proxySession.setProxy({
    mode: 'fixed_servers',
    proxyRules: result.proxyRules,
    ...(result.proxyBypassRules ? { proxyBypassRules: result.proxyBypassRules } : {})
  })
  state.appliedKey = key
  state.settledKey = null
  state.appliedResult = result
  state.credentials = credentials
  setElectronProxyCredentialsForSession(proxySession, credentials)
  await proxySession.closeAllConnections?.()
  state.settledKey = key
  return result
}

/** Wait for the newest policy; apply errors keep requests fail-closed. */
async function awaitProxySessionApplication(proxySession: ProxySession): Promise<boolean> {
  while (true) {
    const state = sessionProxyApplications.get(proxySession)
    if (!state || state.retired) {
      return !state
    }
    const observed = state.tail
    try {
      await observed
    } catch {
      if (state.tail === observed) {
        return false
      }
      continue
    }
    if (state.tail === observed) {
      return !state.retired
    }
  }
}

/** Synchronous readiness check: true only once the newest policy applied (or none is tracked). */
export function isProxySessionApplicationReady(proxySession: ProxySession): boolean {
  const state = sessionProxyApplications.get(proxySession)
  return !state || (!state.retired && state.readiness === 'ready')
}

/** Readiness without waiting: true only once the newest policy applied (or none is tracked). */
export function getProxySessionApplicationReadiness(
  proxySession: ProxySession
): boolean | Promise<boolean> {
  const state = sessionProxyApplications.get(proxySession)
  if (!state || (!state.retired && state.readiness === 'ready')) {
    return true
  }
  if (state.retired || state.readiness === 'failed') {
    return false
  }
  return awaitProxySessionApplication(proxySession)
}

/** True when proxySession is pinned to an app/env fixed_servers override rather than OS system policy. */
export function isProxySessionPinnedOverride(proxySession: ProxySession): boolean {
  const state = sessionProxyApplications.get(proxySession)
  return state !== undefined && !state.retired && state.appliedKey !== null
}

export const proxySessionPolicyGeneration = (proxySession: ProxySession): unknown =>
  sessionProxyApplications.get(proxySession)?.tail

export function applyProxySettingsToSession(
  proxySession: ProxySession,
  settings: NetworkProxySettings,
  options: { env?: Record<string, string | undefined>; probeUrl?: string } = {}
): Promise<ProxyApplyResult> {
  return enqueueSessionProxyApplication(proxySession, (state) =>
    resolveAndApplySessionProxy(proxySession, state, settings, options)
  )
}

export async function ensureElectronProxyFromEnvironment(
  options: {
    proxySession?: ProxySession
    env?: Record<string, string | undefined>
    force?: boolean
    probeUrl?: string
  } = {}
): Promise<ProxyApplyResult> {
  const proxySession = options.proxySession ?? defaultProxySession()
  if (!proxySession) {
    return resolveProxyPolicyWithoutSession({}, options.env ?? process.env)
  }
  return enqueueSessionProxyApplication(proxySession, (state) => {
    if (!options.force && state.appliedResult !== null) {
      if (state.settledKey === proxyMemoKey(state.appliedResult)) {
        return Promise.resolve(state.appliedResult)
      }
      return applySessionProxyResult(proxySession, state, state.appliedResult, state.credentials)
    }
    return resolveAndApplySessionProxy(proxySession, state, {}, options)
  })
}
