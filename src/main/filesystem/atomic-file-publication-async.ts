import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { renameFileWithWindowsRetryAsync } from '../../shared/file-write/windows-retry-file-operations'
import { grantDirAclAsync } from '../windows/windows-directory-acl'
import { assertGuardedFileCurrent } from './concurrent-file-edit-guard'
import { observeFilePublication } from './file-content-observation'
import { isPermissionError } from './permission-errors'

export async function writeFileAtomicallyAsync(
  targetPath: string,
  contents: string | Uint8Array,
  options?: { mode?: number }
): Promise<void> {
  // Rechecked before every rename attempt: a Windows retry waits, and another writer can save meanwhile.
  const stillCurrent = (): boolean => {
    assertGuardedFileCurrent(targetPath)
    return true
  }
  let firstError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    const tmpPath = `${targetPath}.${process.pid}.${randomUUID()}.tmp`
    try {
      await writeFile(tmpPath, contents, { encoding: 'utf-8', mode: options?.mode })
      await renameFileWithWindowsRetryAsync(tmpPath, targetPath, stillCurrent)
      observeFilePublication(targetPath, contents)
      return
    } catch (error) {
      try {
        await rm(tmpPath, { force: true })
      } catch (cleanupError) {
        if (attempt === 0) {
          throw cleanupError
        }
      }
      if (attempt > 0) {
        break
      }
      firstError = error
      if (!isPermissionError(error) || process.platform !== 'win32') {
        break
      }
      try {
        // Chromium can reset inherited userData ACLs after startup; repair the parent and retry once.
        await grantDirAclAsync(dirname(targetPath))
      } catch {
        // Preserve the original write error when ACL repair fails.
        break
      }
    }
  }
  throw firstError
}
