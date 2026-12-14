import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  automaticUpdateSettingsForMode,
  normalizeAutomaticUpdateMode
} from '../../../../../shared/updater/automatic-update-mode'

/** Keeps the tri-state mode and the legacy boolean in agreement so older clients read the same intent. */
export function syncAutomaticUpdateSettingsWrites(
  updates: Partial<GlobalSettings>
): Partial<GlobalSettings> {
  if ('automaticUpdateMode' in updates) {
    Object.assign(
      updates,
      automaticUpdateSettingsForMode(
        normalizeAutomaticUpdateMode(updates.automaticUpdateMode, updates.automaticUpdates)
      )
    )
  } else if ('automaticUpdates' in updates) {
    Object.assign(
      updates,
      automaticUpdateSettingsForMode(updates.automaticUpdates ? 'auto' : 'notify')
    )
  }
  return updates
}
