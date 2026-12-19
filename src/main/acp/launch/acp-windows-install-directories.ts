import { join, win32 } from 'node:path'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'

/** A Windows installer's `<LOCALAPPDATA>\<folder>\bin`, then the profile default it falls back to. */
export function windowsLocalAppDataBinDirectories(
  env: Readonly<Record<string, string>>,
  homePath: string,
  folder: string
): string[] {
  const localAppData = readEnvironmentVariable(env, 'LOCALAPPDATA', 'win32')?.trim()
  return [
    ...new Set([
      ...(localAppData && win32.isAbsolute(localAppData)
        ? [join(localAppData, folder, 'bin')]
        : []),
      join(homePath, 'AppData', 'Local', folder, 'bin')
    ])
  ]
}
