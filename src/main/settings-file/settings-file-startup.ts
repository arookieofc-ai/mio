import { withTimeout } from '../../shared/concurrency/promise-timeout-fallback'
import type { SettingsFileStatus } from '../../shared/settings/settings-file/settings-file-types'
import type { Store } from '../persistence/loading-store/store'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { resolveSettingsFilePath } from './settings-file-path'
import { settingsFileEnabled } from './settings-file-gate'
import type {
  SettingsFileAppliedListener,
  SettingsFileStatusListener
} from './settings-file-service'
import { SettingsFileService } from './settings-file-service'

// The watcher child is busy with workspaces at launch; the first refresh covers the gap.
const WATCH_DELAY_MS = 5_000
const START_TIMEOUT_MS = 3_000
const CLOSE_TIMEOUT_MS = 1_000

type SettingsFileOwner = Pick<RuntimeStore, 'getSettings'>
const services = new WeakMap<SettingsFileOwner, SettingsFileService>()

export function settingsFileFor(store: SettingsFileOwner | null): SettingsFileService | undefined {
  return store ? services.get(store) : undefined
}

/** Writes the last changes before the profile closes; what misses the deadline stays pending. */
export async function closeSettingsFile(store: SettingsFileOwner | null): Promise<void> {
  const closing = settingsFileFor(store)?.close()
  if (closing) {
    await withTimeout(
      closing.catch(() => {}),
      CLOSE_TIMEOUT_MS,
      undefined
    )
  }
}

/** Runs before any window or client reads settings. A failure never blocks launch. */
export async function startSettingsFile(
  store: Store,
  userDataPath: string,
  profileId?: string
): Promise<void> {
  const enabled = settingsFileEnabled(store)
  if (!enabled && !store.getSettings().settingsFileState) {
    return
  }
  const service = new SettingsFileService(store, resolveSettingsFilePath(userDataPath, profileId))
  if (!enabled) {
    service.pause()
    return
  }
  services.set(store, service)
  const started = service
    .start()
    .catch((error: unknown) => console.error('[settings-file] Failed to load settings:', error))
  // A stalled network home folder must not hold the first window; the file still applies later.
  await withTimeout(started, START_TIMEOUT_MS, undefined)
  setTimeout(() => {
    void service
      .startWatching()
      .then(() => service.refresh())
      .catch(() => {})
  }, WATCH_DELAY_MS).unref?.()
}

/** Answers after rereading the file, so the caller never sees a stale error. */
export async function readSettingsFileStatus(
  store: SettingsFileOwner | null,
  args?: { create?: unknown }
): Promise<SettingsFileStatus | null> {
  const service = settingsFileFor(store)
  if (!service) {
    return null
  }
  await service.refresh()
  return args?.create === true ? service.ensureFile() : service.getStatus()
}

/** File edits skip settings.update, so their live effects run here. */
export function onSettingsFileApplied(
  store: SettingsFileOwner | null,
  apply: (change: Parameters<SettingsFileAppliedListener>[0]) => Promise<void>
): (() => void) | undefined {
  return settingsFileFor(store)?.onApplied((change) => {
    apply(change).catch((error: unknown) =>
      console.error('[settings-file] Failed to apply an edited setting:', error)
    )
  })
}

export function onSettingsFileStatusChanged(
  store: SettingsFileOwner | null,
  listener: SettingsFileStatusListener
): (() => void) | undefined {
  return settingsFileFor(store)?.onStatusChanged(listener)
}
