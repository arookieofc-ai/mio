import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { getDefaultVoiceSettings } from '../../../../../shared/mio-profiles/constants'

/** The speech dictation backend has been removed, so voice capture stays disabled on web clients. */
export function followHostVoiceSettings(
  local: GlobalSettings,
  host: Partial<GlobalSettings>
): Partial<GlobalSettings> {
  if (!host.voice) {
    return {}
  }
  const voice = local.voice ?? getDefaultVoiceSettings()
  return {
    voice: {
      ...voice,
      enabled: false,
      sttModel: host.voice.sttModel ?? ''
    }
  }
}
