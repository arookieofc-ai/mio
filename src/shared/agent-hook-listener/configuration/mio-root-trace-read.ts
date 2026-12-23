import { stat } from 'node:fs/promises'
import { join, posix, win32 } from 'node:path'
import { isDefinitiveAbsence } from '../../errors/definitive-filesystem-absence'
import { openDirectory } from '../../open-directory'

export type MioRootTrace = 'absent' | 'present' | 'unknown'

// Check saved markers first (1 stat); Windows treats any existing Mio folder as a trace.
export async function readMioRootTrace(
  roots: readonly string[],
  savedProfileMarkers: readonly string[] = [],
  listFolders = process.platform !== 'win32'
): Promise<MioRootTrace> {
  let result: MioRootTrace = 'absent'
  for (const marker of savedProfileMarkers) {
    try {
      await stat(marker)
      return 'present'
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        result = 'unknown'
      }
    }
  }
  for (const root of new Set(roots)) {
    try {
      if (!listFolders) {
        await stat(root)
        return 'present'
      }
      const directory = await openDirectory(root)
      try {
        if ((await directory.read()) !== null) {
          return 'present'
        }
      } finally {
        await directory.close()
      }
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        result = 'unknown'
      }
    }
  }
  return result
}

export const savedMioProfileMarkers = (userDataPath: string): string[] =>
  ['mio-profile-index.json', 'mio-profile-index.json.bak', 'mio-data.json'].map((name) =>
    join(userDataPath, name)
  )

export const MIO_FOLDER_NAMES = ['mio', 'Mio', 'mio-dev', 'mio-dev-wt']
export const MIO_FOLDER_PARENTS = ['.config', '.local/share', 'Library/Application Support']

export function knownMioAccountRoots(
  home: string,
  env: NodeJS.ProcessEnv,
  extraParents: readonly string[] = [],
  platform: NodeJS.Platform = process.platform
): string[] {
  const windowsRoamingParents =
    platform === 'win32'
      ? [home, env.USERPROFILE?.trim()]
          .filter((dir): dir is string => Boolean(dir))
          .map((dir) => join(dir, 'AppData', 'Roaming'))
      : []
  const parents = [
    ...MIO_FOLDER_PARENTS.map((parent) => join(home, parent)),
    ...windowsRoamingParents,
    ...[env.XDG_CONFIG_HOME, env.XDG_DATA_HOME, env.APPDATA, ...extraParents]
      .map((dir) => dir?.trim())
      .filter((dir): dir is string => Boolean(dir))
  ]
  const isAbsolutePath = platform === 'win32' ? win32.isAbsolute : posix.isAbsolute
  const inheritedRoots = [env.MIO_USER_DATA_PATH, env.MIO_USER_DATA].filter(
    (dir): dir is string => typeof dir === 'string' && isAbsolutePath(dir)
  )
  return [
    ...new Set([
      ...inheritedRoots,
      join(home, '.mio'),
      join(home, '.mio-remote'),
      ...parents.flatMap((parent) => MIO_FOLDER_NAMES.map((name) => join(parent, name)))
    ])
  ]
}
