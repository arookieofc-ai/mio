import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  osSystemProxyDecision,
  osSystemProxySession,
  parseMacSystemProxySettings,
  parseWindowsInternetSettingsProxy,
  setOsSystemProxySessionResolver
} from './os-system-proxy-session'

const WINDOWS_REG_OUTPUT = [
  '',
  'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
  '    ProxyEnable    REG_DWORD    0x1',
  '    ProxyServer    REG_SZ    http=127.0.0.1:8080;https=127.0.0.1:8443;socks=127.0.0.1:1080',
  '    ProxyOverride    REG_SZ    localhost;*.corp.example',
  ''
].join('\r\n')

const MAC_SCUTIL_OUTPUT = [
  '<dictionary> {',
  '  HTTPEnable : 1',
  '  HTTPProxy : 127.0.0.1',
  '  HTTPPort : 8080',
  '  HTTPSEnable : 1',
  '  HTTPSProxy : 127.0.0.1',
  '  HTTPSPort : 8443',
  '  SOCKSEnable : 1',
  '  SOCKSProxy : 127.0.0.1',
  '  SOCKSPort : 1080',
  '  ProxyAutoConfigEnable : 0',
  '  ProxyAutoDiscoveryEnable : 1',
  '  ExceptionsList : <array> {',
  '    0 : corp.example',
  '    1 : 10.0.0.0/8',
  '  }',
  '}'
].join('\n')

afterEach(() => {
  setOsSystemProxySessionResolver(null)
})

describe('parseWindowsInternetSettingsProxy', () => {
  it('parses per-protocol WinINET proxies, SOCKS4, and Chromium-style overrides', () => {
    const settings = parseWindowsInternetSettingsProxy(WINDOWS_REG_OUTPUT)
    expect(settings).toEqual({
      httpProxy: '127.0.0.1:8080',
      httpsProxy: '127.0.0.1:8443',
      socksProxy: '127.0.0.1:1080',
      socksProtocol: 'socks4:',
      pacConfigured: false,
      bypassRules: ['localhost', '*.corp.example'],
      bypassStyle: 'chromium'
    })
  })

  it('shares one WinINET proxy across schemes and disables proxies when ProxyEnable is off', () => {
    const shared = parseWindowsInternetSettingsProxy(
      WINDOWS_REG_OUTPUT.replace(
        'http=127.0.0.1:8080;https=127.0.0.1:8443;socks=127.0.0.1:1080',
        '127.0.0.1:8443'
      )
    )
    expect(shared.httpProxy).toBe('127.0.0.1:8443')
    expect(shared.httpsProxy).toBe('127.0.0.1:8443')
    expect(shared.socksProxy).toBeNull()

    const disabled = parseWindowsInternetSettingsProxy(WINDOWS_REG_OUTPUT.replace('0x1', '0x0'))
    expect(disabled.httpProxy).toBeNull()
    expect(disabled.httpsProxy).toBeNull()
  })

  it('marks AutoConfigURL and AutoDetect as unevaluated auto-config', () => {
    for (const line of [
      '    AutoConfigURL    REG_SZ    http://wpad.corp/proxy.dat',
      '    AutoDetect    REG_DWORD    0x1'
    ]) {
      const settings = parseWindowsInternetSettingsProxy(
        WINDOWS_REG_OUTPUT.replace('    ProxyOverride    REG_SZ    localhost;*.corp.example', line)
      )
      expect(settings.pacConfigured).toBe(true)
    }
  })
})

describe('parseMacSystemProxySettings', () => {
  it('parses scutil proxies, SOCKS5, NO_PROXY-style exceptions, and WPAD', () => {
    const settings = parseMacSystemProxySettings(MAC_SCUTIL_OUTPUT)
    expect(settings).toEqual({
      httpProxy: '127.0.0.1:8080',
      httpsProxy: '127.0.0.1:8443',
      socksProxy: '127.0.0.1:1080',
      socksProtocol: 'socks5:',
      pacConfigured: true,
      bypassRules: ['corp.example', '10.0.0.0/8'],
      bypassStyle: 'no-proxy'
    })
  })
})

describe('osSystemProxyDecision', () => {
  it('answers per-scheme fixed proxies and honors each platform bypass syntax', () => {
    const windows = parseWindowsInternetSettingsProxy(WINDOWS_REG_OUTPUT)
    expect(osSystemProxyDecision(windows, 'https://daily-cloudcode-pa.googleapis.com/')).toBe(
      'PROXY 127.0.0.1:8443'
    )
    expect(osSystemProxyDecision(windows, 'http://daily-cloudcode-pa.googleapis.com/')).toBe(
      'PROXY 127.0.0.1:8080'
    )
    expect(osSystemProxyDecision(windows, 'https://sub.corp.example/')).toBe('DIRECT')

    const mac = parseMacSystemProxySettings(MAC_SCUTIL_OUTPUT)
    // NO_PROXY-style bare hosts cover subdomains; Chromium rules would not.
    expect(osSystemProxyDecision(mac, 'https://api.corp.example/')).toBe('DIRECT')
    expect(osSystemProxyDecision(mac, 'https://daily-cloudcode-pa.googleapis.com/')).toBe(
      'PAC http://system-auto-config'
    )
  })

  it('fails closed on unevaluated PAC before fixed proxies and keeps SOCKS4 unevaluated', () => {
    const windows = parseWindowsInternetSettingsProxy(
      WINDOWS_REG_OUTPUT.replace(
        '    ProxyOverride    REG_SZ    localhost;*.corp.example',
        '    AutoConfigURL    REG_SZ    http://wpad.corp/proxy.dat'
      )
    )
    expect(osSystemProxyDecision(windows, 'https://daily-cloudcode-pa.googleapis.com/')).toBe(
      'PAC http://system-auto-config'
    )

    const socksOnly = parseWindowsInternetSettingsProxy(
      WINDOWS_REG_OUTPUT.replace(
        'http=127.0.0.1:8080;https=127.0.0.1:8443;socks=127.0.0.1:1080',
        'socks=127.0.0.1:1080'
      )
    )
    expect(osSystemProxyDecision(socksOnly, 'https://daily-cloudcode-pa.googleapis.com/')).toBe(
      'SOCKS 127.0.0.1:1080'
    )

    const disabled = parseWindowsInternetSettingsProxy(WINDOWS_REG_OUTPUT.replace('0x1', '0x0'))
    expect(osSystemProxyDecision(disabled, 'https://daily-cloudcode-pa.googleapis.com/')).toBe(
      'DIRECT'
    )
  })
})

describe('osSystemProxySession', () => {
  it('passes the requested platform to the injected resolver and fails closed when it throws', () => {
    const resolver = vi.fn(() => null)
    setOsSystemProxySessionResolver(resolver)
    expect(osSystemProxySession('linux')).toBeNull()
    expect(resolver).toHaveBeenCalledWith('linux')

    setOsSystemProxySessionResolver(() => {
      throw new Error('resolver failed')
    })
    expect(osSystemProxySession('linux')).toBeNull()
  })

  it('never queries the real OS for simulated platforms or unsupported platforms', () => {
    const simulatedPlatform = process.platform === 'win32' ? 'darwin' : 'win32'
    expect(osSystemProxySession(simulatedPlatform)).toBeNull()
    expect(osSystemProxySession('linux')).toBeNull()
  })
})
