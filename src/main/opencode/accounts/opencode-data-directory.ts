import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'

export function resolveOpenCodeDataDirectory(
  environment: NodeJS.ProcessEnv = process.env,
  homeDirectory = readEnvironmentVariable(
    environment,
    process.platform === 'win32' ? 'USERPROFILE' : 'HOME'
  ) || homedir()
): string {
  const xdgDataHome = readEnvironmentVariable(environment, 'XDG_DATA_HOME')?.trim()
  return join(xdgDataHome || join(homeDirectory, '.local', 'share'), 'opencode')
}

export function resolveOpenCodeStorageDirectory(
  environment: NodeJS.ProcessEnv = process.env,
  homeDirectory?: string
): string {
  return join(resolveOpenCodeDataDirectory(environment, homeDirectory), 'storage')
}

export function resolveOpenCodeDatabasePath(
  environment: NodeJS.ProcessEnv = process.env,
  homeDirectory?: string
): string | null {
  const selection = readEnvironmentVariable(environment, 'OPENCODE_DB')?.trim()
  if (selection === ':memory:') {
    return null
  }
  const dataDirectory = resolveOpenCodeDataDirectory(environment, homeDirectory)
  return selection && isAbsolute(selection)
    ? selection
    : join(dataDirectory, selection || 'opencode.db')
}
