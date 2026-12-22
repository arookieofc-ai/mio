import { homedir } from 'node:os'
import { realpathSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  knownMioAccountRoots,
  readMioRootTrace,
  savedMioProfileMarkers,
  type MioRootTrace
} from '../../../shared/agent-hook-listener/configuration/mio-root-trace-read'

let traceAtEntry: MioRootTrace = 'unknown'

export { knownMioAccountRoots, readMioRootTrace, savedMioProfileMarkers, type MioRootTrace }

export function captureMioRootTraceAtEntry(
  roots: readonly string[],
  savedProfileMarkers: readonly string[],
  createdProfile?: string
): void {
  if (!createdProfile) {
    traceAtEntry = readMioRootTrace(roots, savedProfileMarkers)
    return
  }
  try {
    const profile = realpathSync.native(createdProfile)
    const launcherFiles = new Set(['miod-supervisor-stderr.log', 'miod-launch-diag.log'])
    if (readdirSync(profile).some((file) => !launcherFiles.has(file))) {
      traceAtEntry = 'present'
      return
    }
    const otherRoots = roots.filter((root) => {
      try {
        return realpathSync.native(root) !== profile
      } catch {
        return true
      }
    })
    traceAtEntry = readMioRootTrace(otherRoots, savedProfileMarkers)
  } catch {
    traceAtEntry = 'unknown'
  }
}

export function desktopMioEntryTraceInput(
  desktopApp: { getPath(name: 'appData'): string; getName(): string },
  userDataPath: string,
  home: string = homedir(),
  env: NodeJS.ProcessEnv = process.env
): [roots: string[], savedProfileMarkers: string[]] {
  const appDataPath = desktopApp.getPath('appData')
  const trimmedName = desktopApp.getName().trim()
  return [
    [
      userDataPath,
      ...(trimmedName ? [join(appDataPath, trimmedName)] : []),
      join(appDataPath, 'ADE'),
      ...knownMioAccountRoots(home, env, [appDataPath])
    ],
    savedMioProfileMarkers(userDataPath)
  ]
}

export const mioRootTraceAtEntry = (): MioRootTrace => traceAtEntry
