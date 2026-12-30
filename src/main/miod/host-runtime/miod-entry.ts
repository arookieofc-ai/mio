import process from 'node:process'
import { startBackendCore } from '../../backend/core-runtime'
import { desktopCreatedProfile, desktopLauncherChannel } from '../host-lifecycle/miod-lifecycle'
import { initializeDesktopHelpers } from '../../runtime/bun-aot/desktop-aot-runtime'
import { resolveMiodInstallRootAsync, resolveMiodPath, resolveUserDataPath } from './miod-app-paths'
import {
  captureMioRootTraceAtEntry,
  desktopMioEntryTraceInput
} from '../../agent-hooks/installation/mio-root-trace'
import { prepareMiodCliLauncher } from '../serve-startup/miod-cli-launcher'
import { installMiodHostAdapters, runMiodQuitHandlers } from './miod-host-adapters'
import { prepareMiodSecretStoreAndMigrate } from '../credentials/miod-secret-store-startup'
import type { MiodHandle, MiodOptions } from '../serve-startup/miod-start-contract'
import { stampRuntimeSourceEnv } from '../../../shared/remote-runtime/host-catalog/runtime-source-env'
import { MIO_SERVE_SUPERVISED_ENV } from '../../../shared/remote-runtime/serve-supervisor/serve-supervised-terminal-durability'
import { assertGuiIsolationMode } from './miod-gui-isolation'

/** Resolve after transport readiness publishes the desktop-compatible serve payload. */
export async function startMiod(options: MiodOptions = {}): Promise<MiodHandle> {
  // This must run before adapters, path reads, locks, or backend activation.
  assertGuiIsolationMode()
  await installMiodHostAdapters()
  // Inherited terminal identity must not fence miod’s CLI children to the launching desktop.
  stampRuntimeSourceEnv(process.env, null)
  const userDataPath = resolveUserDataPath()
  // Override inherited data roots so CLI-shared Codex homes resolve on this host.
  process.env.MIO_USER_DATA_PATH = userDataPath
  const localDesktop =
    desktopLauncherChannel && !options.pairingAddress && options.bind === undefined
  if (localDesktop) {
    const [roots, markers] = desktopMioEntryTraceInput(
      { getPath: resolveMiodPath, getName: () => 'Mio' },
      userDataPath
    )
    await captureMioRootTraceAtEntry(
      roots,
      markers,
      desktopCreatedProfile ? userDataPath : undefined
    )
    await initializeDesktopHelpers(await resolveMiodInstallRootAsync(), userDataPath)
  }
  return startBackendCore({
    userDataPath,
    localDesktop,
    supervised: process.env[MIO_SERVE_SUPERVISED_ENV] === '1',
    options,
    prepareCliLauncher: prepareMiodCliLauncher,
    prepareSecrets: prepareMiodSecretStoreAndMigrate,
    runQuitHandlers: runMiodQuitHandlers
  })
}
