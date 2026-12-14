// A tool whose tools file names a saved login this computer can't use: nothing is stored under its
// id (a deleted or older-layout file, a moved home folder) or what is stored doesn't open here (a
// reset keychain). What its server offers decides how the owner replaces it: Mio's sign-in, or its
// key entered again.
import type { BotToolServer } from '../../../shared/bot-tools'
import { BoundedMap } from '../../../shared/collections/bounded-map'
import { PrioritySemaphore } from '../../../shared/concurrency/priority-semaphore'
import type { botToolCredentialsReader } from '../bot-tool-credentials'
import { announceBotToolSignInChanged } from '../bot-tool-sign-in-changed'
import { discoverBotToolAuth } from './bot-tool-oauth-discovery'
import { discoveryOptions, now } from './bot-tool-oauth'
import { isSecureOAuthEndpoint } from './secure-oauth-fetch'

type Reader = ReturnType<typeof botToolCredentialsReader>

export type BotToolLostLogin = 'missing' | 'unreadable'

/** How a lost login is replaced: Mio's sign-in, or the key again; null while the server can't say. */
export type BotToolLostLoginFix = 'sign-in' | 'key' | null

export function lostBotToolLogin(reader: Reader, server: BotToolServer): BotToolLostLogin | null {
  const id = 'url' in server ? server.credential : undefined
  if (!id) {
    return null
  }
  return !reader.has(id) ? 'missing' : reader.unreadable(id) ? 'unreadable' : null
}

// A server's answer is kept 10 minutes; a failed probe (offline, 5xx) is kept briefly so a list
// read and its problems check don't probe an unreachable server back to back.
const FIX_TTL_MS = 10 * 60_000
const FAILURE_TTL_MS = 30_000
// One probe is shared by every caller, so none of their signals stop it: its own deadline does,
// counted from when it is asked for, so a queue for a slot can't stretch it.
const PROBE_DEADLINE_MS = 10_000
const probeSlots = new PrioritySemaphore(4)
type CachedFix = {
  at: number
  ttl: number
  fix: Promise<BotToolLostLoginFix>
  /** Set once the probe settles. */
  answer?: BotToolLostLoginFix
  /** What lists show until it settles: the answer before this probe. */
  shown: BotToolLostLoginFix
  /** Tools folders that listed this address, re-read when the answer differs from `shown`. */
  listed: Set<string>
}
const fixes = new BoundedMap<string, CachedFix>({ maxEntries: 256 })

/** Plain-HTTP servers can't sign in, so their saved key is the only thing to re-enter. */
function isInsecureOAuthUrl(url: string): boolean {
  try {
    return !isSecureOAuthEndpoint(new URL(url))
  } catch {
    return false
  }
}

async function probeLostBotToolLoginFix(url: string): Promise<BotToolLostLoginFix> {
  const deadline = AbortSignal.timeout(PROBE_DEADLINE_MS)
  let release: (() => void) | undefined
  try {
    release = await probeSlots.acquire(0, deadline)
    const need = await discoverBotToolAuth(url, {
      ...discoveryOptions(deadline),
      clientRefusalIsUnsupported: true
    })
    return need.kind === 'oauth' ? 'sign-in' : need.kind === 'unavailable' ? null : 'key'
  } catch {
    return null
  } finally {
    release?.()
  }
}

function cachedFix(url: string): CachedFix {
  const kept = fixes.get(url)
  if (kept && now() - kept.at < kept.ttl) {
    return kept
  }
  // A settled null is an answer too: only a probe still running falls back to what it showed.
  const shown = !kept ? null : kept.answer !== undefined ? kept.answer : kept.shown
  const entry: CachedFix = {
    at: now(),
    ttl: FIX_TTL_MS,
    fix: probeLostBotToolLoginFix(url),
    shown,
    listed: new Set(kept?.listed)
  }
  fixes.set(url, entry)
  void entry.fix.then((answer) => {
    entry.answer = answer
    if (answer === null && fixes.get(url) === entry) {
      entry.at = now()
      entry.ttl = FAILURE_TTL_MS
    }
    if (answer !== shown) {
      // Folders still showing this lost login re-register on the re-read this triggers.
      const folders = [...entry.listed]
      entry.listed.clear()
      for (const folder of folders) {
        announceBotToolSignInChanged(folder, { displayOnly: true })
      }
    }
  })
  return entry
}

export async function lostBotToolLoginFix(url: string): Promise<BotToolLostLoginFix> {
  if (isInsecureOAuthUrl(url)) {
    return 'key'
  }
  return cachedFix(url).fix
}

function lostLogins(
  reader: Reader,
  servers: readonly BotToolServer[]
): (readonly [credential: string, url: string])[] {
  return servers.flatMap((server) =>
    'url' in server && server.credential && lostBotToolLogin(reader, server)
      ? [[server.credential, server.url] as const]
      : []
  )
}

/** Show the last answer and refresh the settings list when the background probe changes it. */
export function knownLostBotToolLogins(
  reader: Reader,
  servers: readonly BotToolServer[],
  folder: string
): Map<string, BotToolLostLoginFix> {
  return new Map(
    lostLogins(reader, servers).map(([id, url]) => {
      if (isInsecureOAuthUrl(url)) {
        return [id, 'key' as const]
      }
      const entry = cachedFix(url)
      entry.listed.add(folder)
      return [id, entry.answer !== undefined ? entry.answer : entry.shown]
    })
  )
}

/** Test-only: forget every server's answer. */
export function _resetLostBotToolLoginsForTests(): void {
  fixes.clear()
}
