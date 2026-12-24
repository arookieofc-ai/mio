import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { parse, stringify } from 'smol-toml'
import type { ManagedDataAccountSummary } from '../../shared/agent-accounts/managed-account-types'
import { isRecord } from '../../shared/validation/is-record'
import {
  readPrivateProviderFile,
  writePrivateProviderFile
} from '../credentials/private-provider-file'
import { stageCredentialFile } from '../credentials/credential-file-io'
import { saveGeminiProfile } from './gemini-profile'
import { saveNativeCredentials } from './native-cli-credentials'
import type { ManagedDataAccountStateFile, PrepareAccount } from './managed-data-account-state-file'

export type MagpieDataAccount = {
  sourceId: string
  label: string
  needsSignIn: boolean
} & (
  | {
      provider: 'opencode'
      integration: string
      session?: true
      credential: Record<string, unknown> & { type: 'oauth' | 'api' }
    }
  | { provider: 'devin'; sessionToken: string; apiKey?: true }
  | { provider: 'gemini'; credentials?: string }
  | {
      provider: 'copilot' | 'grok'
      nativeIdentity?: string
      magpieGrokSubject?: string
      data?: Buffer
    }
  | {
      provider: 'opencode'
      console: true
      integration: 'opencode'
      needsSignIn: true
      nativeIdentity?: string
    }
)

export function isMagpieSessionReference(integration: string, credential: unknown): boolean {
  if (
    !isRecord(credential) ||
    credential.type !== 'api' ||
    typeof credential.key !== 'string' ||
    !credential.key.trim()
  ) {
    return false
  }
  if (integration === 'agy-acp') {
    return credential.key === 'agy-host-default' || credential.key.startsWith('agy-isolated:')
  }
  return (
    integration === 'agy-cli' &&
    isRecord(credential.metadata) &&
    typeof credential.metadata.agyHome === 'string' &&
    !!credential.metadata.agyHome.trim()
  )
}

async function profilePath(
  directory: string,
  provider: MagpieDataAccount['provider']
): Promise<string> {
  const data = join(directory, 'data')
  const profile = join(data, provider)
  if (!(await lstat(data)).isDirectory() || !(await lstat(profile)).isDirectory()) {
    throw new Error('Invalid managed profile directory.')
  }
  return join(profile, provider === 'devin' ? 'credentials.toml' : 'auth.json')
}

async function hasSavedMagpieSession(directory: string, integration: string): Promise<boolean> {
  const path = await profilePath(directory, 'opencode')
  const auth: unknown = JSON.parse(await readPrivateProviderFile(path))
  return isRecord(auth) && isMagpieSessionReference(integration, auth[integration])
}

export class LegacyMagpieSessions {
  private readonly ids = new Set<string>()

  async detect(
    accounts: ManagedDataAccountSummary[],
    directoryFor: (id: string) => string
  ): Promise<boolean> {
    for (const account of accounts) {
      const [integration] = account.integrations
      if (
        !account.magpieSourceId ||
        account.credentialKind !== 'api' ||
        account.integrations.length !== 1 ||
        !['agy-cli', 'agy-acp'].includes(integration)
      ) {
        continue
      }
      try {
        if (await hasSavedMagpieSession(directoryFor(account.id), integration)) {
          this.ids.add(account.id)
        }
      } catch {
        // Preserve the stored type if private credentials cannot be verified.
      }
    }
    return this.ids.size > 0
  }

  apply(accounts: ManagedDataAccountSummary[]): void {
    for (const account of accounts) {
      if (this.ids.has(account.id)) {
        account.credentialKind = 'session'
      }
    }
  }
}

export function canRenewMagpieAccount(
  saved: ManagedDataAccountSummary,
  input: MagpieDataAccount
): boolean {
  if (
    !saved.needsSignIn ||
    input.needsSignIn ||
    saved.magpieSourceId !== input.sourceId ||
    saved.label !== input.label ||
    saved.integrations.length !== 1 ||
    saved.openCodeProvider
  ) {
    return false
  }
  if (input.provider !== 'opencode') {
    if (saved.integrations[0] !== input.provider) {
      return false
    }
    if (input.provider === 'devin') {
      return saved.credentialKind === (input.apiKey ? 'api' : 'session')
    }
    if (input.provider === 'gemini') {
      return !!input.credentials
    }
    return (
      !!input.data &&
      (!saved.nativeIdentity || saved.nativeIdentity === input.nativeIdentity) &&
      (!saved.magpieGrokSubject || saved.magpieGrokSubject === input.magpieGrokSubject)
    )
  }
  if ('console' in input) {
    return false
  }
  return (
    saved.integrations[0] === input.integration &&
    saved.credentialKind === (input.session ? 'session' : input.credential.type)
  )
}

export async function renewMagpieAccount(
  directory: string,
  input: MagpieDataAccount
): Promise<void> {
  if (input.provider === 'copilot' || input.provider === 'grok' || input.provider === 'gemini') {
    await saveMagpieLogin(directory, input)
    return
  }
  if ('console' in input) {
    throw new Error('Sign in with OpenCode to reconnect.')
  }
  const devin = input.provider === 'devin'
  const path = await profilePath(directory, input.provider)
  const contents = await readPrivateProviderFile(path)
  if (devin) {
    const current = parse(contents)
    if (typeof current.windsurf_api_key !== 'string') {
      throw new Error('Invalid Devin credentials.')
    }
    await writePrivateProviderFile(
      path,
      stringify({ ...current, windsurf_api_key: input.sessionToken })
    )
  } else if (input.provider === 'opencode') {
    const current: unknown = JSON.parse(contents)
    if (!isRecord(current) || !Object.hasOwn(current, input.integration)) {
      throw new Error('Missing OpenCode login.')
    }
    await writePrivateProviderFile(
      path,
      JSON.stringify({ ...current, [input.integration]: input.credential })
    )
  }
}

async function saveMagpieLogin(
  directory: string,
  account: Extract<MagpieDataAccount, { provider: 'gemini' | 'copilot' | 'grok' }>
): Promise<void> {
  if (account.provider === 'gemini') {
    if (account.credentials) {
      await saveGeminiProfile(join(directory, 'data'), account.credentials, account.label)
    }
  } else if (account.data) {
    await saveNativeCredentials(
      account.provider,
      directory,
      account.data,
      new AbortController().signal
    )
  }
}

export function prepareMagpieAccount(account: MagpieDataAccount): PrepareAccount {
  return async (directory) => {
    const metadata = {
      magpieSourceId: account.sourceId,
      needsSignIn: account.needsSignIn || undefined
    }
    if ('console' in account) {
      return {
        ...metadata,
        integrations: ['opencode'],
        credentialKind: 'oauth',
        nativeIdentity: account.nativeIdentity
      }
    }
    if (account.provider !== 'devin' && account.provider !== 'opencode') {
      await saveMagpieLogin(directory, account)
      return {
        ...metadata,
        integrations: [account.provider],
        nativeIdentity: account.provider === 'gemini' ? undefined : account.nativeIdentity,
        magpieGrokSubject:
          account.provider === 'grok' && account.needsSignIn
            ? account.magpieGrokSubject
            : undefined,
        credentialKind: 'oauth'
      }
    }
    const devin = account.provider === 'devin'
    const file = join(directory, 'data', account.provider, devin ? 'credentials.toml' : 'auth.json')
    const contents = devin
      ? stringify({ windsurf_api_key: account.sessionToken })
      : JSON.stringify({ [account.integration]: account.credential })
    const saved = await stageCredentialFile(file, contents, {
      createDirectory: true,
      durable: true,
      requirePrivateWindowsFile: true
    })
    if (!saved) {
      throw new Error('Could not restrict imported credential file permissions.')
    }
    return {
      integrations: [devin ? 'devin' : account.integration],
      ...metadata,
      credentialKind: devin
        ? account.apiKey
          ? 'api'
          : 'session'
        : account.session
          ? 'session'
          : account.credential.type
    }
  }
}

export async function importMagpieAccount(
  stateFile: ManagedDataAccountStateFile,
  input: MagpieDataAccount,
  renew: boolean
): Promise<'imported' | 'skipped'> {
  const state = stateFile.read(input.provider)
  const identity = 'nativeIdentity' in input ? input.nativeIdentity : undefined
  const existing = state.accounts.find(
    (account) =>
      account.magpieSourceId === input.sourceId || (identity && account.nativeIdentity === identity)
  )
  if (existing) {
    if (!renew || !canRenewMagpieAccount(existing, input)) {
      return 'skipped'
    }
    const { directory } = stateFile.requireAccount(input.provider, existing.id, state)
    await renewMagpieAccount(directory, input)
    if (identity) {
      existing.nativeIdentity = identity
    }
    delete existing.magpieGrokSubject
    delete existing.needsSignIn
    stateFile.persist(input.provider, state)
    return 'imported'
  }
  await stateFile.register(input.provider, input.label, prepareMagpieAccount(input), true)
  return 'imported'
}
