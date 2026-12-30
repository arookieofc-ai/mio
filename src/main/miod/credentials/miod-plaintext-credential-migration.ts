// Seal legacy integration credentials after key loading; gh/glab own their tokens separately.
import { readFileSync } from 'node:fs'
import { access, readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SecretStore } from '../../../shared/secure-storage/secret-store'
import { classifyUnenvelopedCredential } from '../../../shared/secure-storage/secret-at-rest-protection'
import {
  hardenExistingSecureFile,
  writeSecureFile
} from '../../../shared/secure-storage/secure-file'
import { writeCredentialFileAtomic } from '../../credentials/integration-credential-file'
import {
  getWorkspaceTokenDir,
  getWorkspaceTokenPath,
  LEGACY_WORKSPACE_ID
} from '../../linear/accounts/linear-credential-paths'
import { getTokenDir as getJiraTokenDir } from '../../jira/site-credential-store'
import { getSecretPath as getBitbucketSecretPath } from '../../bitbucket/credential-store'
import { getOpenAiKeyPath } from '../../speech/openai-api-key-store'
import {
  API_KEY_ENVELOPE_PREFIX,
  getZcodePlanApiKeyPath
} from '../../zcode/zcode-plan-api-key-store'
import { COOKIE_ENVELOPE_PREFIX, getMiniMaxCookiePath } from '../../minimax/minimax-cookie-store'
import { miniMaxApiKeyEnvelopeFile } from '../../minimax/minimax-api-key-store'
import { openCodeGoApiKeyEnvelopeFile } from '../../opencode/accounts/opencode-go-api-key-store'
import { composioKeyEnvelopeFile } from '../../composio/composio-key-store'
import { openAiCompatibleSpeechProviderEnvelopeFile } from '../../speech/openai-compatible-speech-provider-store'
import {
  assertGuiIsolationMode,
  isGuiIsolationMode,
  MIO_GUI_CREDENTIAL_ROOT
} from '../host-runtime/miod-gui-isolation'

type PlaintextCredentialTarget = {
  path: string
  envelopePrefix?: string
  /** Legacy files can contain bare credentials without an envelope. */
  raw?: boolean
}

type PlaintextCredentialMigrationResult = { sealed: number; failed: number }

async function encFilesIn(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir))
      .filter((name) => name.endsWith('.enc'))
      .map((name) => join(dir, name))
  } catch {
    return []
  }
}

/** Keep production credentials outside disposable MIO_USER_DATA roots. */
export function miodCredentialRoot(env: NodeJS.ProcessEnv = process.env): string {
  if (isGuiIsolationMode(env)) {
    const roots = assertGuiIsolationMode(env)
    if (!roots || !env[MIO_GUI_CREDENTIAL_ROOT]) {
      throw new Error('gui_isolation_credential_root_missing')
    }
    return roots.credentialRoot
  }
  return join(homedir(), '.mio')
}

async function listPlaintextCredentialTargets(): Promise<PlaintextCredentialTarget[]> {
  const [workspaceEncFiles, jiraEncFiles] = await Promise.all([
    encFilesIn(getWorkspaceTokenDir()),
    encFilesIn(getJiraTokenDir())
  ])
  return [
    { path: getWorkspaceTokenPath(LEGACY_WORKSPACE_ID), raw: true },
    ...workspaceEncFiles.map((path) => ({ path, raw: true })),
    ...jiraEncFiles.map((path) => ({ path, raw: true })),
    { path: getBitbucketSecretPath(), raw: true },
    { path: getOpenAiKeyPath(), raw: true },
    { path: getMiniMaxCookiePath(), envelopePrefix: COOKIE_ENVELOPE_PREFIX, raw: true },
    { path: getZcodePlanApiKeyPath(), envelopePrefix: API_KEY_ENVELOPE_PREFIX },
    miniMaxApiKeyEnvelopeFile(),
    openCodeGoApiKeyEnvelopeFile(),
    composioKeyEnvelopeFile(),
    openAiCompatibleSpeechProviderEnvelopeFile()
  ]
}

async function sealTarget(store: SecretStore, target: PlaintextCredentialTarget): Promise<boolean> {
  const original = await readFile(target.path)
  // Restrict permissions even when sealing fails.
  hardenExistingSecureFile(target.path)
  const unchanged = (): boolean => readFileSync(target.path).equals(original)
  const text = original.toString('utf8')
  if (target.envelopePrefix && text.startsWith(target.envelopePrefix)) {
    const plaintextTag = `${target.envelopePrefix}plaintext:`
    if (!text.startsWith(plaintextTag)) {
      return false
    }
    const value = Buffer.from(text.slice(plaintextTag.length), 'base64').toString('utf8')
    if (!value) {
      return false
    }
    const sealed = store.encryptString(value)
    if (store.decryptString(sealed) !== value) {
      throw new Error('sealed value did not read back')
    }
    const envelope = `${target.envelopePrefix}encrypted:${sealed.toString('base64')}`
    return writeSecureFile(target.path, envelope, { durable: true, shouldPublish: unchanged })
  }
  // Old speech JSON may already wrap a sealed key.
  if (
    !target.raw ||
    original.length === 0 ||
    classifyUnenvelopedCredential(original) !== 'plaintext' ||
    (target.path === getOpenAiKeyPath() && text.trimStart().startsWith('{'))
  ) {
    return false
  }
  const sealed = store.encryptString(text)
  if (store.decryptString(sealed) !== text) {
    throw new Error('sealed value did not read back')
  }
  // Preserve concurrent desktop saves to the shared credential directory.
  const published = await writeCredentialFileAtomic(target.path, sealed, unchanged)
  if (published) {
    hardenExistingSecureFile(target.path)
  }
  return published
}

/** Never log credential contents or replace bytes when sealing fails. */
export async function migratePlaintextCredentials(
  store: SecretStore,
  targets?: readonly PlaintextCredentialTarget[],
  log: (message: string) => void = (message) => console.warn(message)
): Promise<PlaintextCredentialMigrationResult> {
  const resolvedTargets = targets ?? (await listPlaintextCredentialTargets())
  const result: PlaintextCredentialMigrationResult = { sealed: 0, failed: 0 }
  for (const target of resolvedTargets) {
    const present = await access(target.path).then(
      () => true,
      () => false
    )
    if (!present) {
      continue
    }
    try {
      if (await sealTarget(store, target)) {
        result.sealed += 1
      }
    } catch (error) {
      result.failed += 1
      log(
        `[secrets] could not seal ${target.path}; left unchanged: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }
  if (result.sealed > 0) {
    log(
      `[secrets] sealed ${result.sealed} credential file(s) that an older server stored in plaintext`
    )
  }
  return result
}
