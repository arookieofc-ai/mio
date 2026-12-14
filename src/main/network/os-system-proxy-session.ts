import { runProcess } from '@mio/process-host'
import { windowsSystem32Binary } from '@mio/process-host/windows-system-binary'
import { matchesProxyBypassRules } from '../../shared/network/proxy-bypass-rules'
import type { ProxySession } from './electron-default-proxy-session'
import { parseProxyBypassTarget } from './system-proxy-pac-rules'

const WINDOWS_INTERNET_SETTINGS_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
const OS_PROXY_QUERY_TIMEOUT_MS = 2_000
const OS_PROXY_QUERY_MAX_OUTPUT_BYTES = 16 * 1024
const REG_VALUE_LINE = /^\s+(\S+)\s+REG_(?:DWORD|SZ)\s+(.*?)\s*$/
const SCUTIL_KEY_LINE = /^\s*([A-Za-z]+)\s*:\s*(.*?)\s*$/
const SCUTIL_INDEXED_ENTRY_LINE = /^\s*\d+\s*:\s*(.*?)\s*$/
const SCUTIL_LIST_END_LINE = /^\s*}\s*$/

/** Fixed OS proxies only; PAC/auto-config needs a browser engine and stays unevaluated headless. */
export type OsSystemProxySettings = {
  httpProxy: string | null
  httpsProxy: string | null
  socksProxy: string | null
  socksProtocol: 'socks5:' | 'socks4:'
  /** PAC/WPAD needs a JS engine; its presence makes unevaluated targets fail closed. */
  pacConfigured: boolean
  bypassRules: string[]
  bypassStyle: 'chromium' | 'no-proxy'
}

function windowsProxyEntries(server: string | null | undefined): Map<string, string> {
  const entries = new Map<string, string>()
  for (const raw of server?.split(';') ?? []) {
    const entry = raw.trim()
    if (!entry) {
      continue
    }
    const separator = entry.indexOf('=')
    if (separator === -1) {
      entries.set('', entry)
    } else {
      entries.set(entry.slice(0, separator).toLowerCase(), entry.slice(separator + 1))
    }
  }
  return entries
}

/** Read-only `reg query` parse of the per-user WinINET proxy settings. */
export function parseWindowsInternetSettingsProxy(regQueryOutput: string): OsSystemProxySettings {
  const values = new Map<string, string>()
  for (const line of regQueryOutput.split(/\r?\n/)) {
    const match = REG_VALUE_LINE.exec(line)
    if (match) {
      values.set(match[1]!, match[2]!)
    }
  }
  const entries = windowsProxyEntries(
    values.get('ProxyEnable') === '0x1' ? values.get('ProxyServer') : null
  )
  const hasProtocolEntries = [...entries.keys()].some((key) => key !== '')
  const sharedProxy = entries.get('') ?? null
  return {
    httpProxy: entries.get('http') ?? (hasProtocolEntries ? null : sharedProxy),
    httpsProxy: entries.get('https') ?? (hasProtocolEntries ? null : sharedProxy),
    socksProxy: entries.get('socks') ?? null,
    // WinINET's socks= entry is SOCKS4; keep it so the resolver fails closed instead of guessing.
    socksProtocol: 'socks4:' as const,
    pacConfigured: Boolean(values.get('AutoConfigURL')) || values.get('AutoDetect') === '0x1',
    bypassRules: (values.get('ProxyOverride') ?? '')
      .split(/[;,]/)
      .map((rule) => rule.trim())
      .filter(Boolean),
    bypassStyle: 'chromium'
  }
}

function macHostPort(values: Map<string, string>, prefix: string): string | null {
  if (values.get(`${prefix}Enable`) !== '1') {
    return null
  }
  const host = values.get(`${prefix}Proxy`)
  const port = values.get(`${prefix}Port`)
  return host && port ? `${host}:${port}` : null
}

/** Read-only `scutil --proxy` parse; macOS SOCKS settings are SOCKS5-only. */
export function parseMacSystemProxySettings(scutilProxyOutput: string): OsSystemProxySettings {
  const values = new Map<string, string>()
  const bypassRules: string[] = []
  let inExceptionsList = false
  for (const line of scutilProxyOutput.split(/\r?\n/)) {
    if (inExceptionsList) {
      if (SCUTIL_LIST_END_LINE.test(line)) {
        inExceptionsList = false
        continue
      }
      const entry = SCUTIL_INDEXED_ENTRY_LINE.exec(line)?.[1] ?? line.trim()
      if (entry) {
        bypassRules.push(entry)
      }
      continue
    }
    if (/^\s*ExceptionsList\s*:/.test(line)) {
      inExceptionsList = true
      continue
    }
    const match = SCUTIL_KEY_LINE.exec(line)
    if (match) {
      values.set(match[1]!, match[2]!)
    }
  }
  return {
    httpProxy: macHostPort(values, 'HTTP'),
    httpsProxy: macHostPort(values, 'HTTPS'),
    socksProxy: macHostPort(values, 'SOCKS'),
    socksProtocol: 'socks5:' as const,
    pacConfigured:
      values.get('ProxyAutoConfigEnable') === '1' || values.get('ProxyAutoDiscoveryEnable') === '1',
    bypassRules,
    bypassStyle: 'no-proxy'
  }
}

/** Chromium PAC-style answer for one target, honoring the OS bypass list in its own syntax. */
export function osSystemProxyDecision(settings: OsSystemProxySettings, targetUrl: string): string {
  const target = parseProxyBypassTarget(targetUrl)
  if (!target) {
    return 'DIRECT'
  }
  if (matchesProxyBypassRules(target, settings.bypassRules.join(';'), settings.bypassStyle)) {
    return 'DIRECT'
  }
  if (settings.pacConfigured) {
    // Headless hosts cannot evaluate PAC JavaScript; fail closed rather than silently going DIRECT.
    return 'PAC http://system-auto-config'
  }
  const schemeProxy = target.scheme === 'http' ? settings.httpProxy : settings.httpsProxy
  if (schemeProxy) {
    return `PROXY ${schemeProxy}`
  }
  if (settings.socksProxy) {
    return `SOCKS${settings.socksProtocol === 'socks5:' ? '5' : ''} ${settings.socksProxy}`
  }
  return 'DIRECT'
}

async function readOsSystemProxyDecision(targetUrl: string): Promise<string> {
  if (process.platform === 'win32') {
    const result = await runProcess({
      program: windowsSystem32Binary('reg.exe'),
      args: ['query', WINDOWS_INTERNET_SETTINGS_KEY],
      timeoutMs: OS_PROXY_QUERY_TIMEOUT_MS,
      maxOutputBytes: OS_PROXY_QUERY_MAX_OUTPUT_BYTES
    })
    if (result.code !== 0) {
      throw new Error('reg.exe could not read the Windows Internet settings')
    }
    return osSystemProxyDecision(parseWindowsInternetSettingsProxy(result.stdout), targetUrl)
  }
  if (process.platform === 'darwin') {
    const result = await runProcess({
      program: '/usr/sbin/scutil',
      args: ['--proxy'],
      timeoutMs: OS_PROXY_QUERY_TIMEOUT_MS,
      maxOutputBytes: OS_PROXY_QUERY_MAX_OUTPUT_BYTES
    })
    if (result.code !== 0) {
      throw new Error('scutil could not read the macOS system proxy')
    }
    return osSystemProxyDecision(parseMacSystemProxySettings(result.stdout), targetUrl)
  }
  throw new Error(`No OS system proxy source on ${process.platform}`)
}

let customResolver: ((platform: NodeJS.Platform) => ProxySession | null) | null = null
let nativeSession: ProxySession | null = null

/** Tests inject a synthetic session; a resolver returning null disables the native reader. */
export function setOsSystemProxySessionResolver(
  resolve: ((platform: NodeJS.Platform) => ProxySession | null) | null
): void {
  customResolver = resolve
}

/** miod has no Electron session, so headless hosts read the OS proxy decision from WinINET or macOS system configuration. */
export function osSystemProxySession(
  platform: NodeJS.Platform = process.platform
): ProxySession | null {
  if (customResolver) {
    try {
      return customResolver(platform)
    } catch {
      return null
    }
  }
  // A platform option that differs from the real host marks a simulated runtime; never query it.
  if (platform !== process.platform || (platform !== 'win32' && platform !== 'darwin')) {
    return null
  }
  nativeSession ??= { resolveProxy: readOsSystemProxyDecision, setProxy: async () => {} }
  return nativeSession
}
