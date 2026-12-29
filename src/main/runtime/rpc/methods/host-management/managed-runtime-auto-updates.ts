// Keeps Mio's own copies current without a client prompting, and checks models before a use update.
import {
  refreshModelRequirementsInBackground,
  settledModelRequirements
} from '../../../../agent-cli-update/agent-cli-model-requirements'
import { compareAppVersions } from '../../../../../shared/app-lifecycle/identity/app-version'
import {
  installedManagedAgentVersion,
  managedAgentCli,
  onManagedAgentUse
} from '../../../../managed-agent-cli/managed-agent-cli-registry'
import { onManagedServerUse } from '../../../../node-runtime/managed-runtime-release'

const AUTO_UPDATE_FIRST_CHECK_MS = 2 * 60_000
const AUTO_UPDATE_USE_THROTTLE_MS = 10 * 60_000
const MODEL_LOOKUP_MIN_AGE_MS = 5 * 60_000
const lastUseCheck = new Map<string, number>()
const readingModels = new Set<string>()
let autoUpdatesStarted = false

/** Use is the signal a copy matters; the installation's own backoff decides whether it downloads. */
export function startManagedRuntimeAutoUpdates(
  installationKeys: () => Iterable<string>,
  checkForUpdate: (key: string) => void
): void {
  if (autoUpdatesStarted) {
    return
  }
  autoUpdatesStarted = true
  const checkForUpdateOnUse = (key: string): void => {
    const now = Date.now()
    if (now - (lastUseCheck.get(key) ?? 0) >= AUTO_UPDATE_USE_THROTTLE_MS) {
      lastUseCheck.set(key, now)
      checkForUpdate(key)
    }
  }
  /** Forgets a remembered release that is, like the copy, too old for a listed model. */
  const checkModelsThenUpdate = async (agent: 'claude' | 'codex'): Promise<void> => {
    if (readingModels.has(agent)) {
      return
    }
    readingModels.add(agent)
    try {
      const { needs } = await settledModelRequirements()
      const { runtime } = managedAgentCli(agent)
      const tooOld = (version?: string | null) =>
        version != null && compareAppVersions(version, needs[agent]) < 0
      if (
        tooOld(installedManagedAgentVersion(agent)) &&
        tooOld(runtime.pin()?.version) &&
        runtime.invalidatePin?.(MODEL_LOOKUP_MIN_AGE_MS)
      ) {
        lastUseCheck.delete(`cli:${agent}`)
      }
      checkForUpdateOnUse(`cli:${agent}`)
    } finally {
      readingModels.delete(agent)
    }
  }
  // Wait out startup so the first check never competes with launching the app.
  setTimeout(() => {
    refreshModelRequirementsInBackground()
    for (const key of installationKeys()) {
      checkForUpdate(key)
    }
    // A server's download is large, so a chat started during startup never begins it early.
    onManagedServerUse((agent) => checkForUpdateOnUse(`server:${agent}`))
  }, AUTO_UPDATE_FIRST_CHECK_MS).unref()
  // The release lookup itself is cached for an hour.
  onManagedAgentUse((agent) =>
    agent === 'claude' || agent === 'codex'
      ? void checkModelsThenUpdate(agent)
      : checkForUpdateOnUse(`cli:${agent}`)
  )
}
