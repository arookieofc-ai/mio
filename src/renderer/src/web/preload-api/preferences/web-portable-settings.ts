import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { SettingsFileState } from '../../../../../shared/settings/settings-file/settings-file-types'
import { callEnvironmentEnvelope } from '../../runtime/client/web-runtime-calls'
import { unwrapRuntimeRpcResult } from '../../../runtime/rpc/calls/runtime-rpc-result'
import { isTauriLocalRuntimeEnvironmentId } from '../../tauri-runtime-startup'

export type PortableSettingsResult = {
  settings: Partial<GlobalSettings>
  settingsFileState: SettingsFileState | undefined
}

export async function readLocalPortableSettings(
  environmentId: string
): Promise<PortableSettingsResult | null> {
  if (!isTauriLocalRuntimeEnvironmentId(environmentId)) {
    return null
  }
  try {
    return unwrapRuntimeRpcResult(
      await callEnvironmentEnvelope<PortableSettingsResult>(
        environmentId,
        'settings.getPortable',
        undefined,
        15_000
      )
    )
  } catch {
    return null
  }
}

export async function writeLocalPortableSettings(
  environmentId: string | undefined,
  updates: Partial<GlobalSettings>
): Promise<PortableSettingsResult | null> {
  if (!environmentId || !isTauriLocalRuntimeEnvironmentId(environmentId)) {
    return null
  }
  return unwrapRuntimeRpcResult(
    await callEnvironmentEnvelope<PortableSettingsResult>(
      environmentId,
      'settings.updatePortable',
      { updates },
      15_000
    )
  )
}
