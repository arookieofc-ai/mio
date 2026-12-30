import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { MIOD_CLI_PACKAGE_FILENAME } from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import {
  setAppEnvironment,
  type AppEnvironment
} from '../../../shared/app-lifecycle/app-environment'
import { createNodeServiceEnvironment } from '../../backend/node-service-environment'
import { setSecretStore } from '../../../shared/secure-storage/secret-store'
import { resolveMiodInstallRoot, resolveMiodPath } from './miod-app-paths'
import { getMiodCliLauncherPath } from '../serve-startup/miod-cli-launcher'
import { createMiodSecretStore, type MiodSecretStore } from '../credentials/miod-secret-store'
import { setSpeechServiceFactories } from '../../speech/speech-runtime-service'
import { miodSpeechServiceFactories } from './miod-speech-services'

let quitRegisteredHandlers = (): void => {}

export function runMiodQuitHandlers(): void {
  quitRegisteredHandlers()
}

function createNodeAppEnvironment(): AppEnvironment {
  const host = createNodeServiceEnvironment({
    getPath: resolveMiodPath,
    getAppPath: () => resolveMiodInstallRoot(),
    getVersion: () => process.env.MIO_VERSION ?? '0.0.0-miod',
    isPackaged: () => true,
    getCliLauncherPath: getMiodCliLauncherPath
  })
  quitRegisteredHandlers = host.runQuitHandlers
  return host.environment
}

let miodSecretStore: MiodSecretStore | null = null

export async function prepareMiodSecretStore(
  keyDir: string,
  userDataPath: string
): Promise<boolean> {
  if (!miodSecretStore) {
    throw new Error('miod_secret_store_not_installed — call installMiodHostAdapters() first')
  }
  return miodSecretStore.prepare({ keyDir, userDataPath })
}

/** Stamp the bundle’s own release so inherited desktop versions cannot misidentify this server. */
export function stampMiodAppVersion(installRoot: () => string = resolveMiodInstallRoot): void {
  let version: unknown
  try {
    const path = join(installRoot(), ...MIOD_CLI_PACKAGE_FILENAME.split('/'))
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    version = parsed && typeof parsed === 'object' && 'version' in parsed ? parsed.version : null
  } catch {
    return
  }
  if (typeof version === 'string' && version.length > 0) {
    process.env.MIO_APP_VERSION = version
  }
}

export async function installMiodHostAdapters(): Promise<void> {
  stampMiodAppVersion()
  setAppEnvironment(createNodeAppEnvironment())
  if (process.env.MIO_SELF_HOSTED_URL === undefined && !process.env.MIO_CLOUD_API_URL) {
    try {
      const path = join(resolveMiodPath('userData'), 'mobile-relay-origin')
      process.env.MIO_SELF_HOSTED_URL = (await readFile(path, 'utf8')).trim()
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        process.env.MIO_SELF_HOSTED_URL = ''
      }
    }
  }
  miodSecretStore = createMiodSecretStore()
  setSecretStore(miodSecretStore)
  setSpeechServiceFactories(miodSpeechServiceFactories)
}
