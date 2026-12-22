import { homedir } from 'node:os'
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
  savedProfileMarkers: readonly string[]
): void {
  traceAtEntry = readMioRootTrace(roots, savedProfileMarkers)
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
      ...knownMioAccountRoots(home, env, [appDataPath])
    ],
    savedMioProfileMarkers(userDataPath)
  ]
}

export const mioRootTraceAtEntry = (): MioRootTrace => traceAtEntry
