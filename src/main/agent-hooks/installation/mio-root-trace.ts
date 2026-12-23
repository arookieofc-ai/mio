import { homedir } from 'node:os'
import { realpath, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  knownMioAccountRoots,
  readMioRootTrace,
  savedMioProfileMarkers,
  type MioRootTrace
} from '../../../shared/agent-hook-listener/configuration/mio-root-trace-read'

let traceAtEntry: MioRootTrace = 'unknown'

export { knownMioAccountRoots, readMioRootTrace, savedMioProfileMarkers, type MioRootTrace }

export async function captureMioRootTraceAtEntry(
  roots: readonly string[],
  savedProfileMarkers: readonly string[],
  createdProfile?: string
): Promise<void> {
  if (!createdProfile) {
    traceAtEntry = await readMioRootTrace(roots, savedProfileMarkers)
    return
  }
  try {
    const profile = await realpath(createdProfile)
    const launcherFiles = new Set(['miod-supervisor-stderr.log', 'miod-launch-diag.log'])
    if ((await readdir(profile)).some((file) => !launcherFiles.has(file))) {
      traceAtEntry = 'present'
      return
    }
    const otherRoots = (
      await Promise.all(
        roots.map((root) =>
          realpath(root).then(
            (real) => (real === profile ? null : root),
            () => root
          )
        )
      )
    ).filter((root): root is string => root !== null)
    traceAtEntry = await readMioRootTrace(otherRoots, savedProfileMarkers)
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
