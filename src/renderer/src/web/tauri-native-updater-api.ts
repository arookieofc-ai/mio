import { prepareAndInvokeAppRestart } from '../../../shared/desktop-api/renderer-restart-wiring'
import { normalizeUpdateDelayDays } from '../../../shared/updater/update-delay'
import { resolveAutomaticUpdateMode } from '../../../shared/updater/automatic-update-mode'
import type { PreloadApi } from '../../../shared/desktop-api/api-types'
import type {
  ChangelogData,
  ChangelogRelease,
  ReleaseBuildListResult,
  UpdateCheckOptions,
  UpdateStatus
} from '../../../shared/updater/update-status-types'
import type { ReleaseChannel } from '../../../shared/updater/release-channel'
import { invokeNative, isTauriNativeHost, listenNative } from './tauri-native-host'

type NativeUpdaterStatus =
  | { state: 'idle' }
  | { state: 'checking'; userInitiated: boolean }
  | {
      state: 'available'
      version: string
      changelog: NativeChangelog | null
    }
  | {
      state: 'not-available'
      userInitiated: boolean
      delayedUpdate?: {
        version: string
        releasedAt: number
        availableAt: number
        delayDays: number
      }
    }
  | { state: 'downloading'; percent: number; version: string }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }

type NativeChangelog = {
  release: {
    title: string
    description: string
    releaseNotesUrl: string
  }
  releasesBehind: number | null
}

type NativeUpdaterApi = NonNullable<Partial<PreloadApi>['updater']>

const EVENT_CHECK_FOR_UPDATES_REQUESTED = 'mio:tauri-ui:checkForUpdates'

/** Adapts Tauri's signed updater commands to the shared renderer updater contract. */
export function createTauriNativeUpdaterApi(): NativeUpdaterApi | undefined {
  if (!isTauriNativeHost()) {
    return undefined
  }

  const runCheck = async (options?: UpdateCheckOptions): Promise<void> => {
    const delayDays = options?.ignoreUpdateDelay
      ? 0
      : normalizeUpdateDelayDays((await window.api?.settings?.get())?.updateDelayDays)
    await invokeNative<NativeUpdaterStatus>('mio_updater_check', {
      args: {
        userInitiated: true,
        ...(delayDays ? { delayDays } : {}),
        includePrerelease: options?.includePrerelease,
        includePerfPrerelease: options?.includePerfPrerelease,
        channel: options?.channel,
        targetTag: options?.targetTag
      }
    })
  }
  // Why options-shaped: the native menu reads pressed modifiers at click time
  // (Windows `GetAsyncKeyState`) and forwards Electron's hidden modifier-click
  // variants, and the settings picker jumps to exact builds. The signed feed
  // has no channel concept, so Rust resolves those against the GitHub release
  // list and reports availability with the release-page URL; installation of
  // channel builds stays manual.
  listenNative<UpdateCheckOptions | undefined>(EVENT_CHECK_FOR_UPDATES_REQUESTED, (options) => {
    void runCheck(options ?? {}).catch(console.error)
  })

  return {
    getVersion: () => invokeNative<string>('mio_updater_get_version'),
    getStatus: async () => mapNativeUpdaterStatus(await getNativeStatus()),
    check: runCheck,
    download: async () => {
      await invokeNative<NativeUpdaterStatus>('mio_updater_download')
    },
    quitAndInstall: async () => {
      await installUpdate()
    },
    dismissNudge: async () => {
      await invokeNative<void>('mio_updater_dismiss_nudge')
    },
    dismissAvailableUpdate: async () => {
      await invokeNative<void>('mio_updater_dismiss_available_update')
    },
    getLinuxPackageInstallInstructions: () =>
      Promise.reject(new Error('Linux package install recovery is not available in Tauri yet.')),
    showLinuxPackage: () =>
      Promise.reject(new Error('Linux package install recovery is not available in Tauri yet.')),
    listBuilds: (channel: ReleaseChannel, options?: { force?: boolean }) =>
      invokeNative<ReleaseBuildListResult>('mio_updater_list_builds', {
        args: { channel, force: options?.force === true }
      }),
    onStatus: (callback) =>
      listenNative<NativeUpdaterStatus>('updater:status', (status) => {
        callback(mapNativeUpdaterStatus(status))
      }),
    // The Tauri build hides a required update's nudge instead of scheduling it to return.
    snoozeRequiredUpdate: async () => {},
    onClearDismissal: () => () => {}
  }
}

async function getNativeStatus(): Promise<NativeUpdaterStatus> {
  return invokeNative<NativeUpdaterStatus>('mio_updater_get_status')
}

function mapNativeUpdaterStatus(status: NativeUpdaterStatus): UpdateStatus {
  switch (status.state) {
    case 'idle':
      return { state: 'idle' }
    case 'checking':
      return { state: 'checking', userInitiated: status.userInitiated }
    case 'available':
      return {
        state: 'available',
        version: status.version,
        releaseUrl:
          status.changelog?.release.releaseNotesUrl ?? 'https://github.com/ely-xilian/mio/releases',
        changelog: mapChangelog(status.changelog)
      }
    case 'not-available':
      return {
        state: 'not-available',
        userInitiated: status.userInitiated,
        ...(status.delayedUpdate && {
          delayedUpdate: {
            ...status.delayedUpdate,
            releasedAt: new Date(status.delayedUpdate.releasedAt).toISOString(),
            availableAt: new Date(status.delayedUpdate.availableAt).toISOString()
          }
        })
      }
    case 'downloading':
      return { state: 'downloading', percent: status.percent, version: status.version }
    case 'downloaded':
      return { state: 'downloaded', version: status.version }
    case 'error':
      return { state: 'error', message: status.message }
  }
}

function mapChangelog(changelog: NativeChangelog | null): ChangelogData | null {
  if (!changelog) {
    return null
  }
  const release: ChangelogRelease = {
    title: changelog.release.title,
    description: changelog.release.description,
    releaseNotesUrl: changelog.release.releaseNotesUrl
  }
  return { release, releasesBehind: changelog.releasesBehind }
}

function installUpdate(expectedVersion?: string): Promise<void> {
  return prepareAndInvokeAppRestart(
    window,
    () => invokeNative<void>('mio_updater_quit_and_install', { expectedVersion }),
    () => window.api.app.awaitBeforeUnloadCheckpoint()
  )
}

export function scheduleTauriUpdateChecks(): () => void {
  if (!isTauriNativeHost()) {
    return () => {}
  }
  let disposed = false
  let timer: ReturnType<typeof setTimeout>
  async function installAvailableUpdate(version: string): Promise<void> {
    const beforeDownload = await window.api.settings.get()
    if (disposed || resolveAutomaticUpdateMode(beforeDownload) !== 'auto') {
      return
    }
    await invokeNative('mio_updater_download', { expectedVersion: version })
    if (disposed) {
      return
    }
    const beforeInstall = await window.api.settings.get()
    if (!disposed && resolveAutomaticUpdateMode(beforeInstall) === 'auto') {
      await installUpdate(version)
    }
  }

  async function check(): Promise<void> {
    try {
      if ((await window.api.app.getIdentity()).isDev || disposed) {
        return
      }
      const settings = await window.api.settings.get()
      const mode = resolveAutomaticUpdateMode(settings)
      if (!disposed && mode !== 'off') {
        const status = await invokeNative<NativeUpdaterStatus>('mio_updater_check', {
          args: {
            userInitiated: false,
            delayDays: normalizeUpdateDelayDays(settings.updateDelayDays)
          }
        })
        if (!disposed && status.state === 'available' && mode === 'auto') {
          await installAvailableUpdate(status.version)
        }
      }
    } catch (error) {
      console.warn('Mio update check failed', error)
    }
    if (!disposed) {
      timer = setTimeout(() => void check(), 4 * 60 * 60 * 1000)
    }
  }
  timer = setTimeout(() => void check(), 30_000)
  return () => {
    disposed = true
    clearTimeout(timer)
  }
}
