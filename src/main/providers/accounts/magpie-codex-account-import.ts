import { readFile } from 'node:fs/promises'
import { resolveMagpieConfigDir } from './magpie-api-provider-import'
import {
  readCodexAuthIdentity,
  type CodexAuthIdentity
} from '../../codex-accounts/credentials/codex-auth-identity'
import { isRecord } from '../../../shared/validation/is-record'

export type MagpieCodexAccountCandidate = {
  sourceId: string
  label: string
  authContents: string
  identity: CodexAuthIdentity
}

export type MagpieCodexAccountReadResult = {
  candidates: MagpieCodexAccountCandidate[]
  ignored: number
}

type MagpieDiscoveryOptions = {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  homeDir?: string
  configDir?: string
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function parseMagpieCodexLogin(value: unknown): MagpieCodexAccountCandidate | null {
  if (!isRecord(value) || value.agent !== 'codex' || value.hidden) {
    return null
  }
  const id = readString(value.id)
  const auth = isRecord(value.auth) ? value.auth : null
  if (!auth) {
    return null
  }
  const mode = readString(auth.auth_mode)
  const tokens = isRecord(auth.tokens) ? auth.tokens : null
  const accessToken = readString(tokens?.access_token)
  const refreshToken = readString(tokens?.refresh_token)
  const idToken = readString(tokens?.id_token)
  const apiKey = readString(auth.OPENAI_API_KEY)
  if (
    (auth.auth_mode !== undefined && (!mode || !['chatgpt', 'chatgptAuthTokens'].includes(mode))) ||
    !accessToken ||
    !refreshToken ||
    !idToken ||
    apiKey ||
    readString(auth.api_key) ||
    readString(auth.apiKey) ||
    auth.personal_access_token ||
    auth.bedrock_api_key ||
    auth.bedrock_access_keys ||
    auth.type === 'api'
  ) {
    return null
  }
  const authContents = JSON.stringify({
    auth_mode: mode ?? 'chatgpt',
    OPENAI_API_KEY: null,
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken,
      id_token: idToken,
      account_id: readString(tokens?.account_id) ?? readString(tokens?.accountId)
    },
    last_refresh: readString(auth.last_refresh) ?? undefined
  })
  const identity = readCodexAuthIdentity(authContents)
  const claims = readCodexAuthIdentity(JSON.stringify({ tokens: { id_token: idToken } }))
  if (
    !identity?.email ||
    !claims?.providerAccountId ||
    claims.providerAccountId !== identity.providerAccountId
  ) {
    return null
  }
  return { sourceId: id ?? claims.providerAccountId, label: identity.email, authContents, identity }
}

export function parseMagpieCodexLogins(contents: string): MagpieCodexAccountReadResult {
  let parsed: unknown
  try {
    const sanitized = contents.charCodeAt(0) === 0xfeff ? contents.slice(1) : contents
    parsed = JSON.parse(sanitized)
  } catch {
    return { candidates: [], ignored: 1 }
  }
  if (!Array.isArray(parsed)) {
    return { candidates: [], ignored: 1 }
  }

  const candidates: MagpieCodexAccountCandidate[] = []
  const seenSourceIds = new Set<string>()
  const seenIdentities = new Set<string>()
  let ignored = 0
  for (const value of parsed) {
    const candidate = parseMagpieCodexLogin(value)
    if (!candidate) {
      ignored += 1
      continue
    }
    const identityKey = candidate.identity.providerAccountId ?? candidate.label.toLowerCase()
    if (seenSourceIds.has(candidate.sourceId) || seenIdentities.has(identityKey)) {
      ignored += 1
      continue
    }
    seenSourceIds.add(candidate.sourceId)
    seenIdentities.add(identityKey)
    candidates.push(candidate)
  }
  return { candidates, ignored }
}

export async function readMagpieCodexLogins(
  options: MagpieDiscoveryOptions = {}
): Promise<MagpieCodexAccountReadResult> {
  try {
    const contents = await readFile(`${resolveMagpieConfigDir(options)}/logins.json`, 'utf8')
    return parseMagpieCodexLogins(contents)
  } catch (error: unknown) {
    const code = isRecord(error) && error.code
    if (code === 'ENOENT') {
      return { candidates: [], ignored: 0 }
    }
    throw new Error('Could not read Magpie login accounts.')
  }
}
