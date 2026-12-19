import { access, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, normalize, parse, resolve, win32 } from 'node:path'
import { readEnvironmentVariable } from '../../../../shared/shell/launch/environment-overlay'
import { normalizeAgentSessionsDir } from '../../discovery/agent-session-directories'
import { normalizedOmpProfile } from '../../../../shared/agent-launch/startup/omp-profile'

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

function safeRoot(value: string): string {
  const trimmed = value.trim()
  const normalized = normalize(trimmed)
  return !trimmed ||
    normalized === '.' ||
    normalized === parse(normalized).root ||
    normalized === win32.parse(normalized).root ||
    /^[a-z]:(?:\.)?$/i.test(normalized)
    ? ''
    : trimmed
}

/** Mirrors OMP dirs.ts on the execution host; an explicit root never falls back. */
export async function resolveOmpSessionsDir(
  options: {
    sessionsDir?: string
    env?: NodeJS.ProcessEnv
    homeDir?: string
    platform?: NodeJS.Platform
  } = {}
): Promise<string> {
  if (options.sessionsDir !== undefined) {
    return safeRoot(options.sessionsDir)
  }
  const env = options.env ?? process.env
  const home = options.homeDir ?? homedir()
  const platform = options.platform ?? process.platform
  // Mio's legacy override accepts a sessions root, agent root, or .omp root.
  const ompCodingAgentDir = readEnvironmentVariable(env, 'OMP_CODING_AGENT_DIR', platform)
  if (ompCodingAgentDir?.trim()) {
    return safeRoot(normalizeAgentSessionsDir(ompCodingAgentDir, '.omp'))
  }
  const ompProfile = readEnvironmentVariable(env, 'OMP_PROFILE', platform)
  const piProfile = readEnvironmentVariable(env, 'PI_PROFILE', platform)
  const profile = normalizedOmpProfile(ompProfile !== undefined ? ompProfile : piProfile)
  if (profile === null) {
    return ''
  }
  const piConfigDir = readEnvironmentVariable(env, 'PI_CONFIG_DIR', platform)
  const baseConfig = join(home, piConfigDir || '.omp')
  const configRoot = profile ? join(baseConfig, 'profiles', profile) : baseConfig
  const defaultAgent = join(configRoot, 'agent')
  const inheritedProfile = normalizedOmpProfile(piProfile)
  const inheritedAgent = inheritedProfile
    ? join(baseConfig, 'profiles', inheritedProfile, 'agent')
    : undefined
  const piCodingAgentDir = readEnvironmentVariable(env, 'PI_CODING_AGENT_DIR', platform)
  const override = !profile && piCodingAgentDir !== inheritedAgent ? piCodingAgentDir : undefined
  const agentDir = override ? resolve(override) : defaultAgent
  if (!safeRoot(agentDir)) {
    return ''
  }
  if (
    (platform === 'linux' || platform === 'darwin') &&
    agentDir === defaultAgent &&
    env.XDG_DATA_HOME
  ) {
    const appRoot = join(env.XDG_DATA_HOME, 'omp')
    const dataRoot = profile ? join(appRoot, 'profiles', profile) : appRoot
    if (await pathExists(dataRoot)) {
      return safeRoot(join(dataRoot, 'sessions'))
    }
  }
  return safeRoot(join(agentDir, 'sessions'))
}

/** Existing session dirs of named profiles: each OMP run picks its profile from its own env, not Mio's. */
export async function ompProfileSessionsDirs(
  options: {
    env?: NodeJS.ProcessEnv
    homeDir?: string
    platform?: NodeJS.Platform
  } = {}
): Promise<string[]> {
  const env = options.env ?? process.env
  const home = options.homeDir ?? homedir()
  const platform = options.platform ?? process.platform
  // The legacy override pins one location; enumeration would widen it.
  if (readEnvironmentVariable(env, 'OMP_CODING_AGENT_DIR', platform)?.trim()) {
    return []
  }
  const piConfigDir = readEnvironmentVariable(env, 'PI_CONFIG_DIR', platform)
  const profilesDir = join(home, piConfigDir || '.omp', 'profiles')
  const xdgProfilesDir =
    (platform === 'linux' || platform === 'darwin') && env.XDG_DATA_HOME
      ? join(env.XDG_DATA_HOME, 'omp', 'profiles')
      : undefined
  const nameGroups = await Promise.all(
    [profilesDir, xdgProfilesDir].map((dir) => (dir ? profileDirNames(dir) : Promise.resolve([])))
  )
  const names = new Set(nameGroups.flat())
  const candidates = [...names].sort().flatMap((name) => [
    // OMP writes here once the profile's XDG dir exists, so ID lookup must find it before older copies.
    ...(xdgProfilesDir ? [join(xdgProfilesDir, name, 'sessions')] : []),
    join(profilesDir, name, 'agent', 'sessions')
  ])
  const checked = await Promise.all(
    candidates.map(async (dir) => ((await pathExists(dir)) ? dir : null))
  )
  return checked.filter((dir): dir is string => dir !== null)
}

async function profileDirNames(profilesDir: string): Promise<string[]> {
  try {
    const entries = await readdir(profilesDir, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isDirectory() && normalizedOmpProfile(entry.name) === entry.name)
      .map((entry) => entry.name)
  } catch {
    return []
  }
}
