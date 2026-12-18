import { chmod, lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { hardenWindowsCredentialPath } from '../../../shared/secure-storage/windows-credential-file-io'

export const API_DIRECTORY = '.mio-api'

export async function ensureApiDirectory(home: string): Promise<string> {
  const directory = join(home, API_DIRECTORY)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const entry = await lstat(directory)
  if (!entry.isDirectory() || (process.getuid && entry.uid !== process.getuid())) {
    throw new Error('Invalid API account directory.')
  }
  if (process.platform === 'win32') {
    if (!(await hardenWindowsCredentialPath(directory, true))) {
      throw new Error('Cannot restrict API account directory access.')
    }
  } else if ((entry.mode & 0o7777) !== 0o700) {
    await chmod(directory, 0o700)
  }
  return directory
}

// Workers that mirror settings run without the account store.
export async function isNativeApiHome(home: string): Promise<boolean> {
  try {
    if (!(await lstat(join(home, API_DIRECTORY))).isDirectory()) {
      throw new Error('Invalid API account directory.')
    }
    return true
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}
