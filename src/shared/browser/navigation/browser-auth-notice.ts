import type { BrowserAuthNotice, BrowserAuthNoticeKind } from '../runtime/runtime-browser-contracts'
import type { BrowserSessionProfile } from '../workspaces/browser-workspace-types'
import {
  SIGN_IN_FIELD_PROBE,
  SIGN_IN_PROMPT_PROBE,
  matchSignInPageUrl
} from './browser-auth-notice-probes'

export {
  AUTH_PROBE_TIMEOUT_MS,
  NON_SIGN_IN_PREFIXES,
  SIGNED_IN_FLOW_SEGMENTS,
  SIGN_IN_FIELD_PROBE,
  SIGN_IN_PATH_SEGMENTS,
  SIGN_IN_PROMPT_PROBE,
  matchSignInPageUrl
} from './browser-auth-notice-probes'
export type { SignInUrlMatch } from './browser-auth-notice-probes'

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

function isBrowserAuthNoticeValue(value: unknown): value is BrowserAuthNoticeValue {
  return typeof value === 'object' && value !== null && 'kind' in value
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
