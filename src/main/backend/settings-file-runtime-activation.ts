import type { Store } from '../persistence/loading-store/store'

/** Applies settings.json before any window or client reads settings; a failure never blocks launch. */
export async function startRuntimeSettingsFile(store: Store, userDataPath: string): Promise<void> {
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
