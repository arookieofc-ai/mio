import { access, constants } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  getAppEnvironment,
  hasAppEnvironment
} from '../../../../shared/app-lifecycle/app-environment'
import { currentWorkerEntryLayout } from '../../../worker-threads/worker-thread-entry-path'

const HELPER_EXECUTABLE = 'mio-worktree-cow-clone'

export function isCowHelperSupportedPlatform(
  platform: NodeJS.Platform = process.platform
): boolean {
  return platform === 'darwin' || platform === 'linux'
}

export async function locateWorktreeCowHelperPath(): Promise<string | null> {
  // Packaged apps trust only their own bundled binary; never fall through to cwd.
  try {
    const layout = currentWorkerEntryLayout(__dirname)
    if (layout.isPackaged) {
      const packagedCandidates = [
        ...(layout.resourcesPath ? [join(layout.resourcesPath, 'bin', HELPER_EXECUTABLE)] : []),
        ...(hasAppEnvironment()
          ? [join(getAppEnvironment().getAppPath(), 'bin', HELPER_EXECUTABLE)]
          : [])
      ]
      for (const candidate of packagedCandidates) {
        try {
          await access(candidate, constants.X_OK)
          return candidate
        } catch {
          // Try the host layout's next resource root.
        }
      }
      return null
    }
  } catch {
    return null
  }
  // Dev/test builds resolve strictly relative to this source or bundled module, never process.cwd().
  const devCandidates = [
    resolve(__dirname, '../../../../../native/worktree-cow-clone/.build', HELPER_EXECUTABLE),
    resolve(
      __dirname,
      '../../../../../native/worktree-cow-clone/.build',
      `${process.platform}-${process.arch}`,
      HELPER_EXECUTABLE
    ),
    resolve(
      __dirname,
      '../../../../../native/worktree-cow-clone/.build',
      process.arch,
      HELPER_EXECUTABLE
    ),
    resolve(__dirname, '../../native/worktree-cow-clone/.build', HELPER_EXECUTABLE)
  ]
  for (const candidate of devCandidates) {
    try {
      await access(candidate, constants.X_OK)
      return candidate
    } catch {
      // Try next relative layout.
    }
  }
  return null
}
