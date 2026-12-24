import { lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileStatSignature } from '../filesystem/file-stat-signature'
import { devinCredential } from './devin-profile'
import type {
  ManagedDataAccountProvider,
  ManagedDataAccountSummary,
  ManagedDataAccountsState
} from '../../shared/agent-accounts/managed-account-types'
import { stageCredentialFile } from '../credentials/credential-file-io'
import { captureOpenCodeAccount } from '../foreign-sqlite-readers/foreign-sqlite-reader-spawn'
import { captureGeminiProfile } from './gemini-profile'
import type { ManagedDataAccountStateFile } from './managed-data-account-state-file'
import { readCredentialSourceFile } from '../credentials/credential-source-file'

const credentialOptions = { createDirectory: true, durable: true, requirePrivateWindowsFile: true }

type ExpectedLogin = Pick<ManagedDataAccountSummary, 'label' | 'nativeIdentity'> & {
  rollback?: () => Promise<void>
}

async function loginSnapshot(directory: string) {
  const entries = await readdir(directory)
  if (entries.length !== 1 || entries[0] !== 'opencode.db') {
    return undefined
  }
  return fileStatSignature(await lstat(join(directory, 'opencode.db'), { bigint: true }))
}

async function captureDataAccountCredentials(
  provider: ManagedDataAccountProvider,
  sourceDataHome: string,
  destinationDataHome: string,
  expected?: ExpectedLogin
) {
  if (provider === 'gemini') {
    await captureGeminiProfile(sourceDataHome, destinationDataHome, expected?.label)
    return { integrations: ['gemini'], credentialKind: 'oauth' as const }
  }
  if (provider === 'devin') {
    const source = join(sourceDataHome, 'devin', 'credentials.toml')
    const content = await readCredentialSourceFile(source, 16 * 1024 * 1024)
    const key = devinCredential(content)
    if (
      !(await stageCredentialFile(
        join(destinationDataHome, 'devin', 'credentials.toml'),
        content,
        credentialOptions
      ))
    ) {
      throw new Error('Could not restrict Devin credential file permissions.')
    }
    return {
      integrations: ['devin'],
      credentialKind: key.startsWith('cog_') ? ('api' as const) : ('session' as const)
    }
  }

  await mkdir(destinationDataHome, { recursive: true, mode: 0o700 })
  if (!(await lstat(destinationDataHome)).isDirectory()) {
    throw new Error('Invalid OpenCode account directory.')
  }
  const staging = await mkdtemp(join(destinationDataHome, '.login-'))
  try {
    const destination = join(staging, 'opencode.db')
    if (!(await stageCredentialFile(destination, '', credentialOptions))) {
      throw new Error('Could not restrict OpenCode credential file permissions.')
    }
    const captured = await captureOpenCodeAccount({
      dbPath: join(sourceDataHome, 'opencode', 'opencode.db'),
      destination,
      expected: expected && { label: expected.label, nativeIdentity: expected.nativeIdentity }
    })
    if ('error' in captured) {
      throw new Error(captured.error)
    }
    const profile = join(destinationDataHome, 'opencode')
    if (expected) {
      const snapshot = await loginSnapshot(staging)
      expected.rollback = async () => {
        if (snapshot && (await loginSnapshot(profile)) === snapshot) {
          await rename(profile, staging)
          if ((await loginSnapshot(staging)) === snapshot) {
            await rm(staging, { recursive: true, force: true })
          }
        }
      }
    }
    await rename(staging, profile)
    return captured
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    throw error
  }
}

export async function registerDataLogin(
  stateFile: ManagedDataAccountStateFile,
  provider: ManagedDataAccountProvider,
  sourceDataHome: string,
  label: string,
  accountId?: string
): Promise<ManagedDataAccountsState> {
  if (!accountId) {
    return stateFile.register(provider, label, (directory) =>
      captureDataAccountCredentials(provider, sourceDataHome, join(directory, 'data'))
    )
  }
  const state = stateFile.read(provider)
  const { account, directory } = stateFile.requireAccount(provider, accountId, state)
  if (
    !account.needsSignIn ||
    !account.magpieSourceId ||
    !['opencode', 'gemini'].includes(provider) ||
    account.integrations.length !== 1 ||
    account.integrations[0] !== provider ||
    account.credentialKind !== 'oauth'
  ) {
    throw new Error('Expected a pending console login.')
  }
  const pending: ExpectedLogin = { label: account.label, nativeIdentity: account.nativeIdentity }
  await captureDataAccountCredentials(provider, sourceDataHome, join(directory, 'data'), pending)
  delete account.needsSignIn
  try {
    return stateFile.persist(provider, state)
  } catch (error) {
    // A failed durable write can already be visible. Roll back only a still-pending login.
    if (pending.rollback && stateFile.requireAccount(provider, accountId).account.needsSignIn) {
      await pending.rollback()
    }
    throw error
  }
}
