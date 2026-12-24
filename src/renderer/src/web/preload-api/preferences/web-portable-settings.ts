import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { SettingsFileState } from '../../../../../shared/settings/settings-file/settings-file-types'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { isTauriLocalRuntimeEnvironmentId } from '../../tauri-runtime-startup'

export type PortableSettingsResult = {
  settings: Partial<GlobalSettings>
  settingsFileState: SettingsFileState | undefined
}

/** The desktop's settings.json, which only its own miod can answer for. */
function onLocalDesktop(): boolean {
  return isTauriLocalRuntimeEnvironmentId(requireActiveEnvironmentOrNull()?.id)
}

export async function readLocalPortableSettings(): Promise<PortableSettingsResult | null> {
  if (!onLocalDesktop()) {
    return null
  }
  try {
    return await callRuntimeResult<PortableSettingsResult>(
      'settings.getPortable',
      undefined,
      15_000
    )
  } catch {
    // Older hosts do not have the file; their local values still apply.
    return null
  }
}

export async function writeLocalPortableSettings(
  updates: Partial<GlobalSettings>
): Promise<PortableSettingsResult | null> {
  if (!onLocalDesktop()) {
    return null
  }
  return await callRuntimeResult<PortableSettingsResult>('settings.updatePortable', { updates })
}
