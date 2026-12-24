import { homedir } from 'node:os'
import path from 'node:path'
import { isRecord } from '../../../shared/validation/is-record'
import { readCredentialSourceFile } from '../../credentials/credential-source-file'

export type MagpieDiscoveryOptions = {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  homeDir?: string
  configDir?: string
}

function readEnvValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const direct = env[name]
  if (direct !== undefined) {
    return direct
  }
  const lower = name.toLowerCase()
  return Object.entries(env).find(([key]) => key.toLowerCase() === lower)?.[1]
}

function resolveHomeDir(options: MagpieDiscoveryOptions): string {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  return (
    options.homeDir ??
    (platform === 'win32'
      ? (readEnvValue(env, 'USERPROFILE') ?? readEnvValue(env, 'HOME'))
      : readEnvValue(env, 'HOME')) ??
    homedir()
  )
}

function resolveConfiguredPath(value: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? path.win32.resolve(value) : path.posix.resolve(value)
}

export function resolveMagpieConfigDir(options: MagpieDiscoveryOptions = {}): string {
  const platform = options.platform ?? process.platform
  if (options.configDir?.trim()) {
    return resolveConfiguredPath(options.configDir.trim(), platform)
  }
  const env = options.env ?? process.env
  const configured = readEnvValue(env, 'MAGPIE_CONFIG_DIR')
  if (configured?.trim()) {
    return resolveConfiguredPath(configured.trim(), platform)
  }
  const home = resolveHomeDir(options)
  if (platform === 'win32') {
    return path.win32.join(home, '.config', 'magpie')
  }
  return path.posix.join(
    readEnvValue(env, 'XDG_CONFIG_HOME')?.trim() || path.posix.join(home, '.config'),
    'magpie'
  )
}

export async function readMagpieFile(file: string): Promise<string | null> {
  try {
    return await readCredentialSourceFile(file, 16 * 1024 * 1024)
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') {
      return null
    }
    throw new Error('Could not read Magpie configuration.')
  }
}

export async function readMagpieJson(file: string, missing: unknown): Promise<unknown> {
  const contents = await readMagpieFile(file)
  if (contents === null) {
    return missing
  }
  try {
    return JSON.parse(contents)
  } catch {
    throw new Error('Could not read Magpie accounts.')
  }
}
