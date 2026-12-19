import { afterEach, expect, it, vi } from 'vitest'
import type { ProxySession } from './electron-default-proxy-session'
import { applyProxySettingsToSession, getProxySessionApplicationReadiness } from './proxy-settings'

afterEach(() => {
  vi.useRealTimers()
})

it('releases the session queue after a stalled system probe and ignores its late answer', async () => {
  vi.useFakeTimers()
  const probe = Promise.withResolvers<string>()
  let route = 'system'
  const session: ProxySession = {
    resolveProxy: () => probe.promise,
    setProxy: async (config) => {
      route = config.proxyRules ?? 'system'
    }
  }
  const system = applyProxySettingsToSession(session, {}, { env: {} })
  const configured = applyProxySettingsToSession(session, {
    httpProxyUrl: 'http://proxy.test:8080'
  })

  await vi.runAllTimersAsync()
  expect(await system).toEqual({ source: 'system' })
  expect((await configured).source).toBe('settings')
  probe.resolve('DIRECT')
  await vi.runAllTimersAsync()
  expect(route).toBe('http://proxy.test:8080')
  expect(getProxySessionApplicationReadiness(session)).toBe(true)
})

it('keeps requests blocked when an environment proxy has unresolved precedence', async () => {
  vi.useFakeTimers()
  const session: ProxySession = {
    resolveProxy: () => new Promise<string>(() => {}),
    setProxy: async () => {}
  }
  const applying = applyProxySettingsToSession(
    session,
    {},
    { env: { HTTPS_PROXY: 'http://proxy.test:8080' } }
  )
  const rejected = expect(applying).rejects.toThrow('Proxy resolution timed out')
  await vi.runAllTimersAsync()
  await rejected
  expect(getProxySessionApplicationReadiness(session)).toBe(false)
})
