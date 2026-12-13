import { lstat, open } from 'node:fs/promises'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'

async function isOwnEmptyRegularFile(path: string): Promise<boolean> {
  try {
    const stats = await lstat(path, { bigint: true })
    return stats.isFile() && stats.nlink === 1n && stats.size === 0n
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

/**
 * Creates the empty file `path`, accepting one already there. A symlink, hard link or non-empty
 * file at that name fails instead of being written through: markers live in user-controlled
 * directories, and a truncating write would follow the alias (upstream orca#53881).
 */
export async function createEmptyMarkerFile(path: string): Promise<void> {
  if (await isOwnEmptyRegularFile(path)) {
    return
  }
  try {
    await (await open(path, 'wx')).close()
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST') {
      if (await isOwnEmptyRegularFile(path)) {
        return
      }
      throw new Error(`Not an empty marker file: ${path}`)
    }
    throw error
  }
}
