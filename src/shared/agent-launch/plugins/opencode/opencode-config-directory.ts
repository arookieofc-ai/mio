import { homedir } from 'node:os'
import { join } from 'node:path'
import { readEnvironmentVariable } from '../../../shell/launch/environment-overlay'

/** OpenCode's Global.config follows XDG_CONFIG_HOME on every supported host. */
export function resolveOpenCodeConfigDirectory(
  environment: NodeJS.ProcessEnv | Record<string, string> = process.env,
  homeDirectory = homedir()
): string {
  const executionHome = readEnvironmentVariable(
    environment,
    process.platform === 'win32' ? 'USERPROFILE' : 'HOME'
  )
  return join(
    readEnvironmentVariable(environment, 'XDG_CONFIG_HOME')?.trim() ||
      join(executionHome || homeDirectory, '.config'),
    'opencode'
  )
}
