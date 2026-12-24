import { createHash } from 'node:crypto'
import { lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser'
import { z } from 'zod'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { isRecord } from '../../shared/validation/is-record'
import type { NativeCliAccountProvider } from '../../shared/agent-accounts/managed-account-types'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../filesystem/local-file-io/local-regular-file-read'
import { stageCredentialFile } from '../credentials/credential-file-io'
import {
  parseCursorSessionToken,
  isCursorSessionTokenExpired
} from '../rate-limits/providers/cursor/cursor-session-token'
import { parseGrokCliLogin } from '../rate-limits/providers/grok/grok-session'

export const nativeCredentialFiles = { copilot: 'config.json', grok: 'auth.json' }

function identityDigest(identity: string): string {
  return createHash('sha256').update(identity).digest('hex')
}

function parseCopilotConfig(raw: string) {
  const errors: ParseError[] = []
  const config: unknown = parse(raw, errors, { allowTrailingComma: true })
  if (errors.length || !isRecord(config)) {
    throw new Error('Invalid Copilot CLI configuration.')
  }
  return config
}

function copilotIdentity(raw: string) {
  const config = parseCopilotConfig(raw)
  const user = config.lastLoggedInUser ?? config.last_logged_in_user
  const users = config.loggedInUsers ?? config.logged_in_users
  const { login, host } = z
    .object({
      login: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,99}$/i),
      host: z.string().default('https://github.com')
    })
    .parse(user ?? (Array.isArray(users) && users.length === 1 ? users[0] : undefined))
  const domain = host
    .toLowerCase()
    .replace(/^https:\/\//, '')
    .replace(/\/$/, '')
  if (domain !== 'github.com' && !/^[a-z0-9-]+\.ghe\.com$/.test(domain)) {
    throw new Error('Unexpected Copilot CLI host.')
  }
  return {
    label: domain === 'github.com' ? login : `${login} · ${domain}`,
    nativeIdentity: identityDigest(`${domain}/${login.toLowerCase()}`)
  }
}

function grokLogin(raw: string) {
  const { session, cursorIssued, data } = parseGrokCliLogin(raw)
  const { email, userId, teamId, accessToken } = session
  const cursorToken = cursorIssued ? parseCursorSessionToken(accessToken) : null
  if (cursorToken && isCursorSessionTokenExpired(cursorToken)) {
    throw new Error('Expired Grok session.')
  }
  const label = email?.trim() || userId?.trim()
  if (label && (label.length > 120 || /[\p{C}\s]/u.test(label) || label === accessToken)) {
    throw new Error('Invalid Grok identity.')
  }
  const subject = userId || cursorToken?.subject || label?.toLowerCase()
  if (!subject && !cursorIssued) {
    throw new Error('Missing Grok identity.')
  }
  // An opaque Cursor session may have no user metadata. Never merge it with another login.
  const nativeIdentity = identityDigest(
    JSON.stringify([cursorIssued ? 'cursor' : 'xai', subject ?? accessToken, teamId])
  )
  return { label: label || `Grok · ${nativeIdentity.slice(0, 8)}`, nativeIdentity, data }
}

async function readCliFile(file: string): Promise<string> {
  if (!(await lstat(file)).isFile()) {
    throw new Error('Invalid CLI account file.')
  }
  const { handle, stats } = await openLocalRegularFile(file)
  try {
    const data = await readLocalFileBounded(handle, 1024 * 1024, stats.size)
    return data.toString('utf8').replace(/^\uFEFF/, '')
  } finally {
    await handle.close()
  }
}

export async function readNativeLogin(provider: NativeCliAccountProvider, home: string) {
  if (!(await lstat(home)).isDirectory()) {
    throw new Error('Invalid CLI account directory.')
  }
  const raw = await readCliFile(join(home, nativeCredentialFiles[provider]))
  return provider === 'copilot'
    ? { ...copilotIdentity(raw), data: Buffer.from(raw) }
    : grokLogin(raw)
}

// Copilot shares its login file with trusted folders and other per-profile settings.
async function refreshCopilotConfig(file: string, data: Buffer): Promise<Buffer> {
  let raw: string
  try {
    raw = await readCliFile(file)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return data
    }
    throw error
  }
  const current = parseCopilotConfig(raw)
  const incoming = parseCopilotConfig(data.toString('utf8'))
  for (const key of [
    'lastLoggedInUser',
    'last_logged_in_user',
    'loggedInUsers',
    'logged_in_users',
    'copilotTokens',
    'copilot_tokens'
  ]) {
    if (key in current || key in incoming) {
      raw = applyEdits(raw, modify(raw, [key], incoming[key], {}))
    }
  }
  return Buffer.from(raw)
}

export async function saveNativeCredentials(
  provider: NativeCliAccountProvider,
  directory: string,
  data: Buffer,
  signal: AbortSignal
): Promise<void> {
  const home = join(directory, 'home')
  await mkdir(home, { mode: 0o700, recursive: true })
  if (!(await lstat(home)).isDirectory()) {
    throw new Error('Invalid CLI account directory.')
  }
  const file = join(home, nativeCredentialFiles[provider])
  const contents = provider === 'copilot' ? await refreshCopilotConfig(file, data) : data
  const saved = await stageCredentialFile(file, contents, {
    createDirectory: true,
    durable: true,
    requirePrivateWindowsFile: true,
    shouldPublish: () => !signal.aborted
  })
  if (!saved) {
    throw new Error('Could not save CLI account.')
  }
}
