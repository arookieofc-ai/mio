import { readdir, realpath } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { MERGE_PENDING_SUFFIX } from '../../../filesystem/merged-directory-link'
import { WRITER_LOCKS } from './codex-thread-writer-locks'
import { isMemoryDirectoryName } from './codex-account-memories-migration'

// Created in the store when missing, so a first account still links its history.
export const STORE_DIRECTORIES = ['sessions', 'archived_sessions', 'rollout-migrations']

// Local logs and scratch; per-home process endpoints (a linked daemon socket would attach an
// account to the ~/.codex login's daemon); state keyed to the home's own path (encrypted secrets
// whose keyring passphrase is named from CODEX_HOME, the Windows sandbox setup); resources Mio
// links or copies itself, including the home's own bundled marketplaces inside `.tmp`.
const PRIVATE_DIRECTORIES = new Set([
  'log',
  'tmp',
  '.tmp',
  'app-server-control',
  'app-server-daemon',
  'ipc',
  'secrets',
  '.sandbox',
  '.sandbox-bin',
  '.sandbox-secrets',
  'skills',
  'hooks',
  'plugins',
  'plugin-state',
  'profile-v2',
  'themes',
  'prompts',
  'rules'
])

export const HISTORY_DIRECTORIES = new Set(['sessions', 'archived_sessions'])

export function isSharedDirectoryName(name: string): boolean {
  return (
    !PRIVATE_DIRECTORIES.has(name) &&
    !isMemoryDirectoryName(name) &&
    !name.startsWith('.mio') &&
    !name.endsWith(MERGE_PENDING_SUFFIX)
  )
}

export async function readDirectoryEntries(path: string) {
  try {
    return await readdir(path, { withFileTypes: true })
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return []
    }
    throw error
  }
}

/** Every folder of the store or the home is shared; files (login, config, prompt recall) and memories stay. */
export async function sharedDirectoryNames(
  storeHome: string,
  accountHome: string
): Promise<string[]> {
  const names = new Set(STORE_DIRECTORIES)
  for (const home of [storeHome, accountHome]) {
    for (const entry of await readDirectoryEntries(home)) {
      if (entry.isDirectory()) {
        names.add(entry.name)
      }
    }
  }
  names.delete(WRITER_LOCKS)
  return [...names].filter(isSharedDirectoryName)
}

export async function isSameDirectory(left: string, right: string): Promise<boolean> {
  const resolve = (path: string): Promise<string | null> =>
    realpath(path).catch((error: unknown) => {
      if (isDefinitiveAbsence(error)) {
        return null
      }
      throw error
    })
  const [a, b] = await Promise.all([resolve(left), resolve(right)])
  return a !== null && a === b
}
