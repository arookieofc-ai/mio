import type { Store } from '../persistence/loading-store/store'

/**
 * Fixed for this launch. `MIO_SETTINGS_FILE` (1 or 0) turns the file on or off on one machine; a
 * profile that already uses the file stays admitted so its changes keep reaching it.
 */
export function settingsFileEnabled(store: Pick<Store, 'getSettings'>): boolean {
  const override = process.env.MIO_SETTINGS_FILE
  if (override === '1') {
    return true
  }
  if (override === '0') {
    return false
  }
  return store.getSettings().settingsFileState !== undefined
}
