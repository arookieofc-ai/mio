import { access } from 'node:fs/promises'
import { dirname } from 'node:path'
import { resolveCanonicalPluginWritePathAsync } from '../../../shared/agent-launch/plugins/opencode/opencode-plugin-atomic-write'
import { grantDirAclAsync } from '../../windows/windows-directory-acl'
import { isPermissionError } from '../../filesystem/permission-errors'

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

// Chromium can reset userData's DACL after the startup grant; keep a per-write backstop.
export async function writeLegacyOpenCodePluginWithAclRetry(
  pluginPath: string,
  writePlugin: () => Promise<void> | void
): Promise<void> {
  try {
    await writePlugin()
  } catch (error) {
    if (process.platform === 'win32' && isPermissionError(error)) {
      try {
        let directory = dirname(await resolveCanonicalPluginWritePathAsync(pluginPath))
        // A denied mkdir needs a grant on its existing parent before it can inherit an ACL.
        while (!(await pathExists(directory)) && dirname(directory) !== directory) {
          directory = dirname(directory)
        }
        await grantDirAclAsync(directory)
        await writePlugin()
        return
      } catch {
        // Preserve the original permission error if the grant or retry fails.
      }
    }
    throw error
  }
}
