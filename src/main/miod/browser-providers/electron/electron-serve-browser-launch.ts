import { setTimeout as delay } from 'node:timers/promises'
import { spawnProcess } from '@mio/process-host'
import { electronIsolatedProfileSwitches } from '../../../../shared/app-lifecycle/launch/electron-isolated-profile-switches'
import { headlessServeOzonePlatformSwitches } from '../../../../shared/app-lifecycle/launch/headless-serve-ozone-platform'
import { BROWSER_SIDECAR_OWNER_ENV } from '../../../../shared/browser/runtime/browser-sidecar-lifetime'
import type { RuntimeMetadata } from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { readRuntimeMetadataAsync } from '../../../runtime/rpc/server/runtime-metadata'
import type { sendMiodSidecarRequest } from '../miod-sidecar-runtime-client'
import { electronServeEnvironment } from './electron-serve-browser-environment'
import { reserveLoopbackPort } from './loopback-port-reservation'
import type { ElectronSidecarProfile } from './electron-sidecar-profile'
import * as SidecarResults from './electron-sidecar-result-schemas'

const START_TIMEOUT_MS = 120_000

export async function launchElectronServeBrowser(args: {
  executablePath: string
  profile: ElectronSidecarProfile
  request: typeof sendMiodSidecarRequest
  signal?: AbortSignal
  onChild: (child: ReturnType<typeof spawnProcess>) => void
}): Promise<{ metadata: RuntimeMetadata; capabilities: readonly string[] }> {
  const { executablePath, profile, request, signal } = args
  const userDataPath = profile.path
  const port = await reserveLoopbackPort()
  signal?.throwIfAborted()
  const child = spawnProcess({
    program: executablePath,
    args: [
      '--serve',
      '--serve-port',
      String(port),
      '--serve-json',
      '--serve-no-pairing',
      ...electronIsolatedProfileSwitches(process.env),
      ...headlessServeOzonePlatformSwitches(process.platform),
      `--user-data-dir=${userDataPath}`
    ],
    env: { ...electronServeEnvironment(userDataPath), [BROWSER_SIDECAR_OWNER_ENV]: '1' },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    serialization: 'json'
  })
  args.onChild(child)
  let spawnError: unknown = null
  // Bundle swaps can race restart; report ENOENT as start failure without crashing miod.
  child.on('error', (error) => {
    spawnError = error
  })
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on('error', () => undefined)
    stream?.resume()
  }
  const deadline = Date.now() + START_TIMEOUT_MS
  let lastError: unknown = null
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    const metadata = await readRuntimeMetadataAsync(userDataPath)
    signal?.throwIfAborted()
    if (metadata) {
      try {
        const status = SidecarResults.RuntimeStatusResult.parse(
          await request(metadata, 'status.get', undefined, 5_000)
        )
        signal?.throwIfAborted()
        if (status.capabilities?.includes('browser.headless.v1')) {
          return { metadata, capabilities: status.capabilities }
        }
        lastError = new Error('Installed Electron app omitted browser.headless.v1.')
      } catch (error) {
        lastError = error
      }
    }
    if (spawnError) {
      lastError = spawnError
      break
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      break
    }
    await delay(100, undefined, { signal })
  }
  throw new Error(
    `Installed Electron browser provider did not become ready: ${
      lastError instanceof Error ? lastError.message : 'no runtime metadata'
    }`
  )
}
