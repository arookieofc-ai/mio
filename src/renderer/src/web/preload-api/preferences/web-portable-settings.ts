import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { SettingsFileState } from '../../../../../shared/settings/settings-file/settings-file-types'
import { callEnvironmentEnvelope } from '../../runtime/client/web-runtime-calls'
import { unwrapRuntimeRpcResult } from '../../../runtime/rpc/calls/runtime-rpc-result'
import { isTauriLocalRuntimeEnvironmentId } from '../../tauri-runtime-startup'

export type PortableSettingsResult = {
  settings: Partial<GlobalSettings>
  settingsFileState: SettingsFileState | undefined
}

export async function localPortableSettings(
  environmentId: string,
  updates?: Partial<GlobalSettings>
): Promise<PortableSettingsResult | null> {
  if (!isTauriLocalRuntimeEnvironmentId(environmentId)) {
    return null
  }
  try {
    return unwrapRuntimeRpcResult(
      await callEnvironmentEnvelope<PortableSettingsResult | null>(
        environmentId,
        updates ? 'settings.updatePortable' : 'settings.getPortable',
        updates ? { updates } : undefined,
        15_000
      )
    )
  } catch {
    return null
  }
}
