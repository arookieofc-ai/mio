import type { createMiodProfileStateStartup } from '../miod/profile-state/miod-profile-state-startup'
import type { createMiodStartupTiming } from '../miod/diagnostics/miod-startup-timing'
import type { BackendCoreProfileShutdown } from './core-profile-shutdown'
import type { Store } from '../persistence/loading-store/store'

export async function prepareBackendProfile(
  userDataPath: string,
  options: Parameters<typeof createMiodProfileStateStartup>[1],
  shutdown: BackendCoreProfileShutdown,
  timed: ReturnType<typeof createMiodStartupTiming>['time']
) {
  const profileState = await import('../miod/profile-state/miod-profile-state-startup')
  const profile = await timed('profile', () =>
    profileState.createMiodProfileStateStartup(userDataPath, options)
  )
  shutdown.store = profile.store
  await timed('settings-file', () => startRuntimeSettingsFile(profile.store, userDataPath))
  return profile
}

/** Applies settings.json before any window or client reads settings; a failure never blocks launch. */
async function startRuntimeSettingsFile(store: Store, userDataPath: string): Promise<void> {
  try {
    const [{ startSettingsFile }, { miodServedProfileId }] = await Promise.all([
      import('../settings-file/settings-file-startup'),
      import('../miod/miod-served-profile')
    ])
    await startSettingsFile(store, userDataPath, miodServedProfileId() ?? undefined)
  } catch (error) {
    console.error('[settings-file] startup failed:', error)
  }
}
