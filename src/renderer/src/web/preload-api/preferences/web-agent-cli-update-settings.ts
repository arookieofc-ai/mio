import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { agentCliUpdatePreferences } from '../../../../../shared/updater/agent-cli-update-mode'
import type { StoredWebRuntimeEnvironment } from '../../pairing/web-runtime-environment'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { zcodePlanSiteOwner } from './web-zcode-plan-site'

/** Host-scoped keys that must never land in browser-local storage. */
const HOST_SCOPED_KEYS = [
  'agentCliUpdateMode',
  'checkAgentCliUpdates',
  'agentCliAutoUpdateDefault'
] as const

export function stripHostScoped(settings: Partial<GlobalSettings>): void {
  for (const key of HOST_SCOPED_KEYS) {
    delete settings[key]
  }
}

export function hasStoredHostScoped(stored: Partial<GlobalSettings>): boolean {
  return HOST_SCOPED_KEYS.some((key) => Object.hasOwn(stored, key))
}

let preferences:
  | { owner: string | null; value: ReturnType<typeof agentCliUpdatePreferences> }
  | undefined

export function publish(
  environment: StoredWebRuntimeEnvironment,
  settings: Partial<GlobalSettings>
): void {
  const owner = zcodePlanSiteOwner(environment)
  if (owner === zcodePlanSiteOwner(requireActiveEnvironmentOrNull())) {
    preferences = { owner, value: agentCliUpdatePreferences(settings) }
  }
}

export function project(settings: GlobalSettings): GlobalSettings {
  const environment = requireActiveEnvironmentOrNull()
  const value =
    preferences?.owner === zcodePlanSiteOwner(environment) ? preferences.value : undefined
  return {
    ...settings,
    agentCliUpdateMode: value?.agentCliUpdateMode,
    checkAgentCliUpdates: value?.checkAgentCliUpdates,
    agentCliAutoUpdateDefault: value?.agentCliAutoUpdateDefault
  }
}

/** The two host-writable fields; agentCliAutoUpdateDefault stays main-owned. */
export function updates(settings: Partial<GlobalSettings>): Partial<GlobalSettings> {
  const runtime: Partial<GlobalSettings> = {}
  if (
    settings.agentCliUpdateMode === 'off' ||
    settings.agentCliUpdateMode === 'remind' ||
    settings.agentCliUpdateMode === 'auto'
  ) {
    runtime.agentCliUpdateMode = settings.agentCliUpdateMode
  }
  if (typeof settings.checkAgentCliUpdates === 'boolean') {
    runtime.checkAgentCliUpdates = settings.checkAgentCliUpdates
  }
  return runtime
}
