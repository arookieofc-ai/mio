// This app's `mio` CLI by absolute path, as its own terminals get it (mio-cli-child-path.ts), for
// the MCP config entries that run it. Resolved once per data folder: a run's launcher doesn't move.
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { prependMioCliDirToChildPath } from './mio-cli-child-path'

const resolved = new Map<string, Promise<string | null>>()

export function thisAppMioCliLauncher(userDataPath: string): Promise<string | null> {
  const existing = resolved.get(userDataPath)
  if (existing) {
    return existing
  }
  const pending = prependMioCliDirToChildPath(
    {},
    {
      isPackaged: getAppEnvironment().isPackaged(),
      userDataPath,
      resourcesPath: process.resourcesPath ?? null
    }
  )
  resolved.set(userDataPath, pending)
  return pending
}
