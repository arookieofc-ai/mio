import { statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { readEnvironmentVariable } from '../../shared/shell/launch/environment-overlay'

const LOCAL_APP_DATA_MAX_LENGTH = 32_768

export type DefaultHermesHomeInput = {
  homeDir?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  directoryExists?: (candidate: string) => boolean
}

function usableLocalAppData(value: string | undefined): string | null {
  const candidate = value?.trim()
  if (
    !candidate ||
    candidate.length > LOCAL_APP_DATA_MAX_LENGTH ||
    candidate.includes('\0') ||
    !isAbsolute(candidate)
  ) {
    return null
  }
  return resolve(candidate)
}

function isExistingDirectory(candidate: string): boolean {
  return statSync(candidate, { throwIfNoEntry: false })?.isDirectory() === true
}

async function isExistingDirectoryAsync(candidate: string): Promise<boolean> {
  try {
    return (await stat(candidate)).isDirectory()
  } catch {
    return false
  }
}

/**
 * The Hermes home when `HERMES_HOME` is unset. Windows installs land in
 * `%LOCALAPPDATA%\hermes`, not a dotfolder in the user profile. The dotfolder
 * still wins on Windows when it exists and the LOCALAPPDATA tree does not,
 * which is the pre-LOCALAPPDATA install Hermes Desktop keeps honouring.
 */
export function resolveDefaultHermesHome(input: DefaultHermesHomeInput = {}): string {
  const dotfolderHome = join(input.homeDir ?? homedir(), '.hermes')
  const platform = input.platform ?? process.platform
  if (platform !== 'win32') {
    return dotfolderHome
  }
  const localAppData = usableLocalAppData(
    readEnvironmentVariable(input.env ?? process.env, 'LOCALAPPDATA', platform)
  )
  if (!localAppData) {
    return dotfolderHome
  }
  const localAppDataHome = join(localAppData, 'hermes')
  const directoryExists = input.directoryExists ?? isExistingDirectory
  return !directoryExists(localAppDataHome) && directoryExists(dotfolderHome)
    ? dotfolderHome
    : localAppDataHome
}

export function getHermesHome(env: NodeJS.ProcessEnv = process.env, homeDir?: string): string {
  const explicit = readEnvironmentVariable(env, 'HERMES_HOME', process.platform)?.trim()
  return explicit ? explicit : resolveDefaultHermesHome({ env, homeDir })
}

export async function resolveDefaultHermesHomeAsync(
  input: Omit<DefaultHermesHomeInput, 'directoryExists'> & {
    directoryExists?: (candidate: string) => Promise<boolean> | boolean
  } = {}
): Promise<string> {
  const dotfolderHome = join(input.homeDir ?? homedir(), '.hermes')
  const platform = input.platform ?? process.platform
  if (platform !== 'win32') {
    return dotfolderHome
  }
  const localAppData = usableLocalAppData(
    readEnvironmentVariable(input.env ?? process.env, 'LOCALAPPDATA', platform)
  )
  if (!localAppData) {
    return dotfolderHome
  }
  const localAppDataHome = join(localAppData, 'hermes')
  const checkDirectoryExists = input.directoryExists ?? isExistingDirectoryAsync
  return !(await checkDirectoryExists(localAppDataHome)) &&
    (await checkDirectoryExists(dotfolderHome))
    ? dotfolderHome
    : localAppDataHome
}

export async function getHermesHomeAsync(
  env: NodeJS.ProcessEnv = process.env,
  homeDir?: string
): Promise<string> {
  const explicit = readEnvironmentVariable(env, 'HERMES_HOME', process.platform)?.trim()
  return explicit ? explicit : resolveDefaultHermesHomeAsync({ env, homeDir })
}

export { resolveHermesActiveProfileHome } from '../../shared/hermes/hermes-active-profile-home'
