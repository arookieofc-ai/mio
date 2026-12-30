import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { startMiodWithHost } from '../miod/host-lifecycle/miod-lifecycle'
import type { MiodHandle, MiodOptions } from '../miod/serve-startup/miod-start-contract'
import { activateBackendServices } from './service-composition'
import { BackendCoreProfileShutdown } from './core-profile-shutdown'

export type BackendCoreHost = {
  userDataPath: string
  localDesktop: boolean
  supervised: boolean
  options: MiodOptions
  prepareCliLauncher(): Promise<void>
  prepareSecrets(userDataPath: string): Promise<void>
  runQuitHandlers(): void
}

export async function startBackendCore(host: BackendCoreHost): Promise<MiodHandle> {
  const { userDataPath } = host
  let closeObservability = (): Promise<void> => Promise.resolve()
  const profileShutdown = new BackendCoreProfileShutdown()
  const { readiness, instance, stop } = await startMiodWithHost(
    userDataPath,
    (registerCleanup) =>
      activateBackendServices({
        supervised: host.supervised,
        registerCleanup,
        activate: async (cleanup) => {
          const { activateBackendRuntime } = await import('./core-runtime-activation')
          return activateBackendRuntime(host, cleanup, profileShutdown, (close) => {
            closeObservability = close
          })
        }
      }),
    async () => {
      try {
        host.runQuitHandlers()
      } finally {
        // Close after quit handlers, including failed ones, so their spans reach disk.
        const closing = closeObservability()
        closeObservability = () => Promise.resolve()
        await closing
      }
    },
    profileShutdown.checkpoint
  )
  const version = getAppEnvironment().getVersion()
  return {
    readiness,
    managedStop: { version, runtimeId: readiness.runtimeId, instance },
    stop
  }
}
