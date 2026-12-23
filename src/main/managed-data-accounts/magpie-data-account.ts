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
import type { PrepareAccount } from './managed-data-account-state-file'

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
  | { provider: 'devin'; sessionToken: string }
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
  if (input.provider === 'devin') {
    return saved.integrations[0] === 'devin' && saved.credentialKind === 'session'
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
  } else {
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

export function prepareMagpieAccount(account: MagpieDataAccount): PrepareAccount {
  return async (directory) => {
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
      magpieSourceId: account.sourceId,
      credentialKind: devin || account.session ? 'session' : account.credential.type,
      needsSignIn: account.needsSignIn || undefined
    }
  }
}
