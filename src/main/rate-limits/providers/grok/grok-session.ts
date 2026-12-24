import { isRecord } from '../../../../shared/validation/is-record'

export type GrokAuthSession = {
  accessToken: string
  userId: string | null
  email: string | null
  teamId: string | null
  expiresAtMs: number | null
  oidcClientId: string | null
}

type TokenizedGrokAuthEntry = Record<string, unknown> & { key: string }

export type GrokAuthReadResult =
  | { status: 'missing' }
  | { status: 'error'; error: string }
  | { status: 'ok'; session: GrokAuthSession; cursorIssued?: true }

function getGrokAuthReadError(err: unknown): string {
  if (err instanceof SyntaxError) {
    return 'Grok auth file is invalid'
  }
  // Keep filesystem paths/usernames out of renderer and mobile account state.
  return 'Unable to read Grok auth file'
}

function isTokenizedEntry(value: unknown): value is TokenizedGrokAuthEntry {
  return isRecord(value) && typeof value.key === 'string' && value.key.trim().length > 0
}

function parseExpiresAtMs(iso: unknown): number | null {
  if (typeof iso !== 'string' || !iso) {
    return null
  }
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

// Prefer default xAI OAuth over stale alternate issuers.
const PREFERRED_GROK_AUTH_ISSUER = 'https://auth.x.ai'
// Grok Build 2.0's Cursor-issued sign-in; xAI billing rejects its token with 401 (#54210).
const CURSOR_GROK_AUTH_KEY = 'cursor::session'

function sessionFromAuthEntry(authEntry: TokenizedGrokAuthEntry): GrokAuthSession {
  return {
    accessToken: authEntry.key,
    userId: typeof authEntry.user_id === 'string' ? authEntry.user_id : null,
    email: typeof authEntry.email === 'string' ? authEntry.email : null,
    teamId: typeof authEntry.team_id === 'string' ? authEntry.team_id : null,
    expiresAtMs: parseExpiresAtMs(authEntry.expires_at),
    oidcClientId: typeof authEntry.oidc_client_id === 'string' ? authEntry.oidc_client_id : null
  }
}

function isPreferredGrokAuthKey(key: string): boolean {
  return key === PREFERRED_GROK_AUTH_ISSUER || key.startsWith(`${PREFERRED_GROK_AUTH_ISSUER}::`)
}

type GrokSelection = { key: string; entry: TokenizedGrokAuthEntry; session: GrokAuthSession }

function selectGrokAuthEntry(
  parsed: Record<string, unknown>,
  loginOnly: boolean
): GrokSelection | null {
  let preferredKeySeen = false
  let expiredPreferred: GrokSelection | null = null
  let fallback: GrokSelection | null = null
  let cursor: GrokSelection | null = null
  for (const [key, entry] of Object.entries(parsed)) {
    const preferred = isPreferredGrokAuthKey(key)
    preferredKeySeen ||= preferred
    if (!isTokenizedEntry(entry)) {
      continue
    }
    const candidate = { key, entry, session: sessionFromAuthEntry(entry) }
    if (preferred) {
      if (isGrokAccessTokenFresh(candidate.session)) {
        return candidate
      }
      expiredPreferred ??= candidate
    } else if (key === CURSOR_GROK_AUTH_KEY) {
      cursor = candidate
    } else if (!loginOnly) {
      fallback ??= candidate
    }
  }
  // A fresh CLI login can only publish OAuth. Usage retains the expired-account guidance.
  if (loginOnly) {
    return cursor
  }
  return expiredPreferred ?? (preferredKeySeen ? null : fallback) ?? cursor
}

export function parseGrokCliLogin(raw: string) {
  const parsed: unknown = JSON.parse(raw)
  const selected = isRecord(parsed) && selectGrokAuthEntry(parsed, true)
  if (!selected || !isGrokAccessTokenFresh(selected.session)) {
    throw new Error('Missing Grok login.')
  }
  return {
    session: selected.session,
    cursorIssued: selected.key === CURSOR_GROK_AUTH_KEY,
    data: Buffer.from(JSON.stringify({ [selected.key]: selected.entry }))
  }
}

export function parseGrokAuthSession(raw: string): GrokAuthReadResult {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) {
      return { status: 'error', error: 'Grok auth file is invalid' }
    }
    const selected = selectGrokAuthEntry(parsed, false)
    if (!selected) {
      return { status: 'missing' }
    }
    return {
      status: 'ok',
      session: selected.session,
      ...(selected.key === CURSOR_GROK_AUTH_KEY && { cursorIssued: true })
    }
  } catch (err) {
    return { status: 'error', error: getGrokAuthReadError(err) }
  }
}

const TOKEN_SKEW_MS = 5 * 60 * 1000

export function isGrokAccessTokenFresh(session: GrokAuthSession): boolean {
  if (session.expiresAtMs === null) {
    // Missing expiry is inconclusive; the billing endpoint can still reject the token.
    return true
  }
  return session.expiresAtMs - Date.now() > TOKEN_SKEW_MS
}
