import { lstat } from 'node:fs/promises'
import { stripByteOrderMark } from '../../shared/text/byte-order-mark'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../filesystem/local-file-io/local-regular-file-read'

export async function readCredentialSourceFile(file: string, limit = 1024 * 1024): Promise<string> {
  const before = await lstat(file)
  if (!before.isFile() || before.nlink !== 1 || before.size > limit) {
    throw new Error('Invalid CLI account file.')
  }
  const { handle, stats } = await openLocalRegularFile(file)
  try {
    if (before.dev !== stats.dev || before.ino !== stats.ino || stats.nlink !== 1) {
      throw new Error('CLI credentials changed during sign in.')
    }
    const data = await readLocalFileBounded(handle, limit, stats.size)
    return stripByteOrderMark(data.toString('utf8'))
  } finally {
    await handle.close()
  }
}
