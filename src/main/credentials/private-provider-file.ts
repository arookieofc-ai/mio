import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { readPrivateWindowsCredentialFile } from '../../shared/secure-storage/windows-credential-file-io'
import { readLocalFileBounded } from '../filesystem/local-file-io/local-regular-file-read'
import { stageCredentialFile } from './credential-file-io'

const MAX_CONFIG_BYTES = 4 * 1024 * 1024

export async function readPrivateProviderFile(
  path: string,
  limit = MAX_CONFIG_BYTES
): Promise<string> {
  const before = await lstat(path)
  if (!before.isFile() || before.nlink !== 1 || before.size > limit) {
    throw new Error('Invalid provider file.')
  }
  if (process.platform === 'win32') {
    const bytes = await readPrivateWindowsCredentialFile(path, limit)
    if (!bytes) {
      throw new Error('Missing provider file.')
    }
    return bytes.toString('utf8')
  }
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const file = await handle.stat()
    if (
      !file.isFile() ||
      file.ino !== before.ino ||
      file.dev !== before.dev ||
      file.nlink !== 1 ||
      file.uid !== process.getuid?.() ||
      (file.mode & 0o077) !== 0
    ) {
      throw new Error('Invalid provider file permissions.')
    }
    return (await readLocalFileBounded(handle, limit, file.size)).toString('utf8')
  } finally {
    await handle.close()
  }
}

export async function writePrivateProviderFile(
  path: string,
  data: string,
  limit = MAX_CONFIG_BYTES,
  expected?: string
): Promise<void> {
  if (Buffer.byteLength(data) > limit) {
    throw new Error('Provider configuration exceeds the size limit.')
  }
  if (
    !(await stageCredentialFile(path, data, {
      durable: true,
      requirePrivateWindowsFile: true,
      shouldPublish:
        expected === undefined
          ? undefined
          : async () => (await readPrivateProviderFile(path, limit)) === expected
    }))
  ) {
    throw new Error('Could not restrict provider file permissions.')
  }
}
