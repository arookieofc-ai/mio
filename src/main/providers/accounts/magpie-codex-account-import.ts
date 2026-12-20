import { readFile } from 'node:fs/promises'
import { resolveMagpieConfigDir } from './magpie-api-provider-import'
import {
  readCodexAuthIdentity,
  type CodexAuthIdentity
} from '../../codex-accounts/credentials/codex-auth-identity'
import { isRecord } from '../../../shared/validation/is-record'

type MagpieCodexLoginRecord = {
  id: string
  agent: string
  user: string | null
  auth: Record<string, unknown>
}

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

function parseLogin(value: unknown): MagpieCodexLoginRecord | null {
  if (!isRecord(value) || value.agent !== 'codex') {
    return null
  }
  const id = readString(value.id)
  const auth = isRecord(value.auth) ? value.auth : null
  if (!id || !auth) {
    return null
  }
  const mode = readString(auth.auth_mode)
  const tokens = isRecord(auth.tokens) ? auth.tokens : null
  const accessToken = readString(tokens?.access_token)
  const refreshToken = readString(tokens?.refresh_token)
  const idToken = readString(tokens?.id_token)
  const apiKey = readString(auth.OPENAI_API_KEY)
  if (
    !mode ||
    !['chatgpt', 'chatgptAuthTokens'].includes(mode) ||
    !accessToken ||
    !refreshToken ||
    !idToken ||
    apiKey
  ) {
    return null
  }
  return {
    id,
    agent: 'codex',
    user: readString(value.user),
    auth
  }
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
    const record = parseLogin(value)
    if (!record) {
      ignored += 1
      continue
    }
    const authContents = JSON.stringify(record.auth)
    const identity = readCodexAuthIdentity(authContents)
    if (!identity?.email) {
      ignored += 1
      continue
    }
    const identityKey =
      identity.providerAccountId ||
      identity.workspaceAccountId ||
      `email:${identity.email.toLowerCase()}`
    if (seenSourceIds.has(record.id) || seenIdentities.has(identityKey)) {
      ignored += 1
      continue
    }
    seenSourceIds.add(record.id)
    seenIdentities.add(identityKey)
    candidates.push({
      sourceId: record.id,
      label: identity.email,
      authContents,
      identity
    })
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
