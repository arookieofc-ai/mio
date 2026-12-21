import { join } from 'node:path'
import { stringify } from 'smol-toml'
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
      credential: Record<string, unknown> & { type: 'oauth' | 'api' }
    }
  | { provider: 'devin'; sessionToken: string }
)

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
      credentialKind: devin ? 'session' : account.credential.type,
      needsSignIn: account.needsSignIn || undefined
    }
  }
}
