// Agent Platform needs a Google Cloud project and location; fill them from the host's gcloud setup.

import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { readEnvironmentVariable } from '../../shared/shell/launch/environment-overlay'

const DEFAULT_LOCATION = 'global'

function gcloudConfigDirectory(env: Readonly<Record<string, string>>): string {
  const read = (name: string) => readEnvironmentVariable(env, name, process.platform)
  const cloudsdkConfig = read('CLOUDSDK_CONFIG')
  if (cloudsdkConfig) {
    return cloudsdkConfig
  }
  if (process.platform === 'win32') {
    const appData = read('APPDATA')
    if (appData) {
      return join(appData, 'gcloud')
    }
  }
  const home = read('HOME') ?? read('USERPROFILE') ?? homedir()
  return join(home, '.config', 'gcloud')
}

const AdcFileSchema = lazyZodSchema(() =>
  z.object({
    quota_project_id: z.string().trim().min(1).optional(),
    project_id: z.string().trim().min(1).optional()
  })
)

/** ADC's quota project, else a service account key's own project. */
async function readAdcProject(path: string): Promise<string | null> {
  try {
    const parsed = AdcFileSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
    return parsed.success ? (parsed.data.quota_project_id ?? parsed.data.project_id ?? null) : null
  } catch {
    return null
  }
}

/** `project = …` under [core] of gcloud's active configuration. */
async function readGcloudProject(
  configDirectory: string,
  env: Readonly<Record<string, string>>
): Promise<string | null> {
  const active =
    readEnvironmentVariable(env, 'CLOUDSDK_ACTIVE_CONFIG_NAME', process.platform) ||
    (await readFile(join(configDirectory, 'active_config'), 'utf8').catch(() => '')).trim() ||
    'default'
  const ini = await readFile(
    join(configDirectory, 'configurations', `config_${active}`),
    'utf8'
  ).catch(() => '')
  let core = false
  for (const line of ini.split(/\r?\n/)) {
    const section = /^\s*\[(.+)\]\s*$/.exec(line)
    if (section) {
      core = section[1].trim() === 'core'
      continue
    }
    const entry = core ? /^\s*project\s*=\s*(\S+)\s*$/.exec(line) : null
    if (entry) {
      return entry[1]
    }
  }
  return null
}

/** The ADC file Google's libraries read: GOOGLE_APPLICATION_CREDENTIALS, else gcloud's default. */
export function agentPlatformCredentialsFile(env: Readonly<Record<string, string>>): string {
  return (
    readEnvironmentVariable(env, 'GOOGLE_APPLICATION_CREDENTIALS', process.platform) ||
    join(gcloudConfigDirectory(env), 'application_default_credentials.json')
  )
}

/** Saved values win, then the launch environment, then ADC's project, then gcloud's project. */
export async function resolveAgentPlatformProject(
  saved: { gcpProject?: string; gcpLocation?: string },
  env: Readonly<Record<string, string>>
): Promise<{ project: string | null; location: string }> {
  const configDirectory = gcloudConfigDirectory(env)
  const adcFile = agentPlatformCredentialsFile(env)
  const project =
    saved.gcpProject ||
    readEnvironmentVariable(env, 'GOOGLE_CLOUD_PROJECT', process.platform) ||
    (await readAdcProject(adcFile)) ||
    readEnvironmentVariable(env, 'CLOUDSDK_CORE_PROJECT', process.platform) ||
    (await readGcloudProject(configDirectory, env))
  return {
    project: project || null,
    location:
      saved.gcpLocation ||
      readEnvironmentVariable(env, 'GOOGLE_CLOUD_LOCATION', process.platform) ||
      DEFAULT_LOCATION
  }
}

/** The server prefers these variables over its settings file, so they carry the resolved values. */
export async function agentPlatformEnvironment(
  saved: { gcpProject?: string; gcpLocation?: string },
  env: Readonly<Record<string, string>>
): Promise<Record<string, string>> {
  const { project, location } = await resolveAgentPlatformProject(saved, env)
  // Google's Go client finds ADC under HOME, not CLOUDSDK_CONFIG, so name the file Mio read.
  const explicitCredentials = readEnvironmentVariable(
    env,
    'GOOGLE_APPLICATION_CREDENTIALS',
    process.platform
  )
  const cloudsdkConfig = readEnvironmentVariable(env, 'CLOUDSDK_CONFIG', process.platform)
  const adcFile =
    !explicitCredentials && cloudsdkConfig
      ? join(cloudsdkConfig, 'application_default_credentials.json')
      : null
  const adcExists = adcFile ? (await stat(adcFile).catch(() => null))?.isFile() === true : false
  return {
    ...(project ? { GOOGLE_CLOUD_PROJECT: project } : {}),
    GOOGLE_CLOUD_LOCATION: location,
    ...(adcFile && adcExists ? { GOOGLE_APPLICATION_CREDENTIALS: adcFile } : {})
  }
}
