import { resolve } from 'node:path'
import { getSystemCodexHomePath } from './codex-home-paths'
import {
  readBashStartupEnvVar,
  readShellStartupEnvVar
} from '../../../pty/shell-startup/shell-startup-env'
import { readPowerShellProfileEnvValues } from '../../../pty/shell-startup/powershell-profile-env'

export function resolveCustomCodexHomeOverride(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform
): string | undefined {
  const codexHome = readOwnEnvValue(env, 'CODEX_HOME', platform)?.trim()
  if (!codexHome) {
    return undefined
  }
  const mioCodexHome = readOwnEnvValue(env, 'MIO_CODEX_HOME', platform)?.trim()
  const normalizedCodexHome = normalizePathForComparison(codexHome, platform)
  const normalizedMioCodexHome = mioCodexHome
    ? normalizePathForComparison(mioCodexHome, platform)
    : undefined
  // Custom native homes need ownership tracking before Mio can safely mutate and clean them.
  return normalizedCodexHome !== normalizedMioCodexHome &&
    normalizedCodexHome !== normalizePathForComparison(getSystemCodexHomePath(), platform)
    ? codexHome
    : undefined
}

export function hasCustomCodexHomeOverride(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): boolean {
  return resolveCustomCodexHomeOverride(env, platform) !== undefined
}

export function hasCustomCodexHomeOverrideForLaunch(
  launchEnv?: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (
    hasCustomCodexHomeOverride(
      {
        CODEX_HOME: getLaunchEnvValue(launchEnv, 'CODEX_HOME', platform),
        MIO_CODEX_HOME: getLaunchEnvValue(launchEnv, 'MIO_CODEX_HOME', platform)
      },
      platform
    )
  ) {
    return true
  }
  // PowerShell profiles use USERPROFILE, which Windows supplies even without HOME.
  const home = getLaunchEnvValue(launchEnv, platform === 'win32' ? 'USERPROFILE' : 'HOME', platform)
  if (!home) {
    return false
  }
  // Windows panes may use either PowerShell edition or Git Bash.
  const shellCodexHomes =
    platform === 'win32'
      ? [
          ...readPowerShellProfileEnvValues('CODEX_HOME', home),
          readBashStartupEnvVar('CODEX_HOME', home)
        ]
      : [
          readShellStartupEnvVar(
            'CODEX_HOME',
            home,
            getLaunchEnvValue(launchEnv, 'SHELL', platform),
            getLaunchEnvValue(launchEnv, 'XDG_CONFIG_HOME', platform)
          )
        ]
  return shellCodexHomes.some(
    (codexHome) =>
      codexHome !== undefined && hasCustomCodexHomeOverride({ CODEX_HOME: codexHome }, platform)
  )
}

type LaunchEnvKey =
  | 'CODEX_HOME'
  | 'MIO_CODEX_HOME'
  | 'HOME'
  | 'USERPROFILE'
  | 'SHELL'
  | 'XDG_CONFIG_HOME'

function findOwnEnvKey(
  env: NodeJS.ProcessEnv,
  key: LaunchEnvKey,
  platform: NodeJS.Platform
): string | undefined {
  if (Object.hasOwn(env, key)) {
    return key
  }
  if (platform !== 'win32') {
    return undefined
  }
  const upper = key.toUpperCase()
  return Object.keys(env).find((candidate) => candidate.toUpperCase() === upper)
}

// An own key explicitly set to undefined is a clear, so it wins over any alias.
function readOwnEnvValue(
  env: NodeJS.ProcessEnv,
  key: LaunchEnvKey,
  platform: NodeJS.Platform
): string | undefined {
  const matchedKey = findOwnEnvKey(env, key, platform)
  return matchedKey === undefined ? undefined : env[matchedKey]
}

export function getLaunchEnvValue(
  launchEnv: NodeJS.ProcessEnv | undefined,
  key: LaunchEnvKey,
  platform: NodeJS.Platform
): string | undefined {
  if (launchEnv) {
    const matchedKey = findOwnEnvKey(launchEnv, key, platform)
    if (matchedKey !== undefined) {
      return launchEnv[matchedKey]
    }
  }
  return process.env[key]
}

function normalizePathForComparison(value: string, platform: NodeJS.Platform): string {
  const normalized = resolve(value)
  return platform === 'win32' ? normalized.toLowerCase() : normalized
}
