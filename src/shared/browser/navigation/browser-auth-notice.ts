/* oxlint-disable max-lines -- Browser auth notices keep probe, parsing, and profile presentation rules together. */

import type { BrowserAuthNotice, BrowserAuthNoticeKind } from '../runtime/runtime-browser-contracts'
import type { BrowserSessionProfile } from '../workspaces/browser-workspace-types'

export const SIGN_IN_PATH_SEGMENTS = new Set([
  'login',
  'log-in',
  'log_in',
  'logon',
  'signin',
  'sign-in',
  'sign_in',
  'signon',
  'servicelogin',
  'authenticate'
])
const SIGN_IN_HOST_LABELS = new Set([
  'login',
  'signin',
  'auth',
  'sso',
  'accounts',
  'id',
  'identity'
])
export const SIGNED_IN_FLOW_SEGMENTS = new Set([
  'oauth',
  'oauth2',
  'authorize',
  'consent',
  'device',
  'callback',
  'logout',
  'signout',
  'sign-out'
])
export const NON_SIGN_IN_PREFIXES = new Set([
  'docs',
  'doc',
  'guide',
  'guides',
  'help',
  'blog',
  'wiki',
  'articles',
  'reference'
])
export const AUTH_PROBE_TIMEOUT_MS = 1_500
const MAX_PATH_SEGMENTS = 2

const BROWSER_FAMILY_LABELS: Readonly<Record<string, string>> = {
  chrome: 'Chrome',
  chromium: 'Chromium',
  brave: 'Brave',
  arc: 'Arc',
  edge: 'Edge',
  firefox: 'Firefox',
  safari: 'Safari',
  comet: 'Comet',
  helium: 'Helium',
  vivaldi: 'Vivaldi'
}

export type BrowserAuthNoticeProfile = {
  profileId: string
  profileLabel: string
  importedFrom?: string
}

export type BrowserAuthNoticeDraft = {
  kind: BrowserAuthNoticeKind
  httpStatus?: number
}

export function toBrowserAuthNoticeProfile(
  profile: Pick<BrowserSessionProfile, 'id' | 'label' | 'source'>
): BrowserAuthNoticeProfile {
  const importedFrom = profile.source
    ? BROWSER_FAMILY_LABELS[profile.source.browserFamily]
    : undefined
  return {
    profileId: profile.id,
    profileLabel: profile.label,
    ...(importedFrom ? { importedFrom } : {})
  }
}

function isIpLiteral(host: string): boolean {
  return host.includes(':') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
}

function stripExtension(segment: string): string {
  return segment.replace(/\.(php|html?|aspx?|jsp|do)$/, '')
}

function pathSegments(url: URL): string[] {
  return url.pathname.toLowerCase().split('/').filter(Boolean).map(stripExtension)
}

function hasSignInPath(segments: readonly string[]): boolean {
  if (segments.length > 0 && NON_SIGN_IN_PREFIXES.has(segments[0] ?? '')) {
    return false
  }
  const head = segments.slice(0, MAX_PATH_SEGMENTS)
  if (head.some((segment) => SIGN_IN_PATH_SEGMENTS.has(segment))) {
    return true
  }
  const last = head.at(-1)
  return (
    (head.length === 1 && last === 'session') ||
    (last === 'new' && (head.at(-2) === 'session' || head.at(-2) === 'sessions'))
  )
}

export type SignInUrlMatch = { needsField: boolean }

/** Whether an http(s) URL looks like a sign-in page (including localhost and internal hosts). */
export function matchSignInPageUrl(rawUrl: string): SignInUrlMatch | null {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null
  }
  const host = url.hostname.toLowerCase()
  const segments = pathSegments(url)
  if (segments.some((segment) => SIGNED_IN_FLOW_SEGMENTS.has(segment))) {
    return null
  }
  const byPath = hasSignInPath(segments)
  const byHost =
    !isIpLiteral(host.replace(/^\[|\]$/g, '')) &&
    host.includes('.') &&
    SIGN_IN_HOST_LABELS.has(host.split('.')[0] ?? '')
  if (!byPath && !byHost) {
    return null
  }
  return { needsField: !byPath }
}

/** Origin and path only: query and hash may carry tokens. */
export function httpStatusPathKey(rawUrl: string): string | null {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null
  }
  return `${url.origin}${url.pathname}`
}

export function normalizeHttpStatus(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 999
    ? value
    : undefined
}

export const SIGN_IN_FIELD_PROBE = `(() => {
  const visible = (el) => {
    if (el.disabled || el.readOnly) return false
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const rect = el.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) return false
    const style = getComputedStyle(el)
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05
  }
  const accountName = /user|email|login|account|identifier/i
  for (const input of document.querySelectorAll('input')) {
    const type = (input.getAttribute('type') || 'text').toLowerCase()
    const autocomplete = (input.getAttribute('autocomplete') || '').toLowerCase()
    if (autocomplete.includes('new-password')) continue
    const credential =
      type === 'password' ||
      type === 'email' ||
      autocomplete.includes('username') ||
      autocomplete.includes('webauthn') ||
      autocomplete.includes('current-password') ||
      (type === 'text' && accountName.test((input.name || '') + ' ' + (input.id || '')))
    if (credential && visible(input)) return true
  }
  return false
})()`

export const SIGN_IN_PROMPT_PROBE = `(() => {
  const MAX_SCAN = 250
  const SIGN_IN_SEGMENTS = new Set(${JSON.stringify([...SIGN_IN_PATH_SEGMENTS])})
  const NON_SIGN_IN_PREFIXES = new Set(${JSON.stringify([...NON_SIGN_IN_PREFIXES])})
  const SIGNED_IN_FLOW_SEGMENTS = new Set(${JSON.stringify([...SIGNED_IN_FLOW_SEGMENTS])})
  const SIGN_IN_TEXT = /^(sign[\\s-]?in|log[\\s-]?in)(\\s+(with\\s+\\S+|to\\s+\\S+|here|now|again))?$/i

  const visible = (el) => {
    if (el.disabled || el.getAttribute('aria-hidden') === 'true') return false
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const rect = el.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && (s.opacity === '' || Number(s.opacity) > 0.05)
  }

  const parseHttpUrl = (raw) => {
    if (!raw) return null
    try {
      const url = new URL(raw, location.href)
      return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
    } catch {
      return null
    }
  }

  const classifyHref = (url) => {
    const segs = url.pathname.toLowerCase().split('/').filter(Boolean).map((s) => s.replace(/\\.(php|html?|aspx?|jsp|do)$/, ''))
    if (segs.length === 0) return 'other'
    if (NON_SIGN_IN_PREFIXES.has(segs[0]) || segs.some((s) => SIGNED_IN_FLOW_SEGMENTS.has(s))) return 'excluded'
    const head = segs.slice(0, 2)
    if (head.some((s) => SIGN_IN_SEGMENTS.has(s))) return 'sign-in'
    const last = head[head.length - 1]
    return (head.length === 1 && last === 'session') || (last === 'new' && (head[head.length - 2] === 'session' || head[head.length - 2] === 'sessions')) ? 'sign-in' : 'other'
  }

  let scanned = 0
  for (const input of document.querySelectorAll('input')) {
    if (++scanned > MAX_SCAN) break
    if (input.readOnly) continue
    const type = (input.getAttribute('type') || 'text').toLowerCase()
    const ac = (input.getAttribute('autocomplete') || '').toLowerCase()
    if (ac.includes('new-password')) continue
    if ((type === 'password' || ac.includes('current-password') || ac.includes('username') || ac.includes('webauthn')) && visible(input)) return true
  }

  scanned = 0
  for (const form of document.querySelectorAll('form[action]')) {
    if (++scanned > MAX_SCAN) break
    const actionUrl = parseHttpUrl(form.getAttribute('action'))
    if (actionUrl && classifyHref(actionUrl) === 'sign-in' && visible(form)) return true
  }

  scanned = 0
  for (const el of document.querySelectorAll('a[href], button, input[type="submit"], input[type="button"], [role="button"], [role="link"]')) {
    if (++scanned > MAX_SCAN) break
    const hrefUrl = el.tagName === 'A' ? parseHttpUrl(el.getAttribute('href')) : null
    const hrefKind = hrefUrl ? classifyHref(hrefUrl) : 'other'
    if (hrefKind === 'sign-in') {
      if (visible(el)) return true
      continue
    }
    if (hrefKind === 'excluded') continue
    const primary = ((el.tagName === 'INPUT' ? el.value : el.textContent) || '').trim()
    const label = (primary || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()
    if (label.length > 0 && label.length <= 40 && SIGN_IN_TEXT.test(label) && visible(el)) return true
  }

  return false
})()`

export function isBrowserAuthNoticeKind(value: unknown): value is BrowserAuthNoticeKind {
  return (
    value === 'http-auth-error' || value === 'sign-in-page' || value === 'not-found-sign-in-prompt'
  )
}

export function buildBrowserAuthNotice(
  kind: BrowserAuthNoticeKind,
  profile: BrowserAuthNoticeProfile,
  httpStatus?: number
): BrowserAuthNotice {
  const status = normalizeHttpStatus(httpStatus)
  return {
    kind,
    ...(status !== undefined ? { httpStatus: status } : {}),
    profileId: profile.profileId,
    profileLabel: profile.profileLabel,
    ...(profile.importedFrom ? { importedFrom: profile.importedFrom } : {})
  }
}

/** Classifies a settled page into a boolean-probe draft or complete notice. */
export async function detectBrowserAuthNoticeDraft(input: {
  url: string
  httpStatus: number | null
  probe: (expression: string) => Promise<boolean>
}): Promise<BrowserAuthNoticeDraft | undefined> {
  const { url, httpStatus, probe } = input
  if (httpStatus === 401 || httpStatus === 403) {
    return { kind: 'http-auth-error', httpStatus }
  }
  if (httpStatus === null || httpStatus < 400) {
    const signInMatch = matchSignInPageUrl(url)
    if (!signInMatch) {
      return undefined
    }
    if (!signInMatch.needsField) {
      return httpStatus !== null && httpStatus > 0
        ? { kind: 'sign-in-page', httpStatus }
        : { kind: 'sign-in-page' }
    }
    return (await probe(SIGN_IN_FIELD_PROBE))
      ? httpStatus !== null && httpStatus > 0
        ? { kind: 'sign-in-page', httpStatus }
        : { kind: 'sign-in-page' }
      : undefined
  }
  if (httpStatus === 404) {
    return (await probe(SIGN_IN_PROMPT_PROBE))
      ? { kind: 'not-found-sign-in-prompt', httpStatus: 404 }
      : undefined
  }
  return undefined
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

type BrowserAuthNoticeValue = {
  kind: unknown
  httpStatus?: unknown
  profileId?: unknown
  profileLabel?: unknown
  importedFrom?: unknown
}

function isBrowserAuthNoticeValue(value: object): value is BrowserAuthNoticeValue {
  return 'kind' in value
}

/** Keeps only known fields; fills a draft from the page's profile and preserves a sidecar's complete notice. */
export function resolveBrowserAuthNotice(
  value: unknown,
  profile: BrowserAuthNoticeProfile
): BrowserAuthNotice | undefined {
  if (typeof value !== 'object' || value === null || !isBrowserAuthNoticeValue(value)) {
    return undefined
  }
  const raw = value
  if (!isBrowserAuthNoticeKind(raw.kind)) {
    return undefined
  }
  const status = normalizeHttpStatus(raw.httpStatus)
  const profileId = nonEmptyString(raw.profileId)
  const profileLabel = nonEmptyString(raw.profileLabel)
  if (profileId && profileLabel) {
    const importedFrom = nonEmptyString(raw.importedFrom)
    return {
      kind: raw.kind,
      ...(status !== undefined ? { httpStatus: status } : {}),
      profileId,
      profileLabel,
      ...(importedFrom ? { importedFrom } : {})
    }
  }
  return buildBrowserAuthNotice(raw.kind, profile, status)
}
