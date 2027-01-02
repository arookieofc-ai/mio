import Constants from 'expo-constants'
import { useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'
import { MioPlayStorePresence } from '../../modules/mio-play-store-presence/src'
import {
  loadAppUpdatePreferences,
  saveAppUpdateCheck,
  saveDismissedAppUpdateVersion
} from '../storage/app-update-preferences'
import { appStoreUpdateSource } from './app-store-update-source'
import { createAppUpdateChecker, type AppUpdateState } from './app-update-checker'
import type { AppUpdateSource } from './app-update-source'
import {
  createGithubReleaseUpdateSource,
  PLAY_ANDROID_RELEASE_TAG_PREFIX,
  RETIRED_ANDROID_RELEASE_TAG_PREFIX
} from './github-release-update-source'
import { openExternalLink } from '../platform/external-links/external-link'

// expoConfig is embedded binary manifest because app does not use expo-updates; SDK 55 removed nativeAppVersion. Revisit version source if adopting OTA updates.
export const installedAppVersion: string | null = Constants.expoConfig?.version ?? null

/** The retired upstream GitHub APK uses the original Android package ID. */
export const isRetiredGithubAndroidApp =
  Platform.OS === 'android' && Constants.expoConfig?.android?.package === 'com.stably.orca.mobile'

/** Play delivers this install's updates and forbids other update channels. */
export const isGooglePlayInstall =
  Platform.OS === 'android' && (MioPlayStorePresence?.isInstalledByPlayStore() ?? false)

/** The channel that installed this binary. */
function resolveAppUpdateSource(): AppUpdateSource | null {
  if (Platform.OS === 'android') {
    if (isGooglePlayInstall) {
      return null
    }
    const fetchRelease: typeof fetch = (input, init) => fetch(input, init)
    if (isRetiredGithubAndroidApp) {
      return createGithubReleaseUpdateSource(fetchRelease, RETIRED_ANDROID_RELEASE_TAG_PREFIX)
    }
    if (Constants.expoConfig?.extra?.androidReleaseChannel === 'play') {
      return createGithubReleaseUpdateSource(fetchRelease, PLAY_ANDROID_RELEASE_TAG_PREFIX)
    }
    return createGithubReleaseUpdateSource(fetchRelease)
  }
  if (Platform.OS === 'ios') {
    return appStoreUpdateSource
  }
  return null
}

const appUpdateSource = resolveAppUpdateSource()

/** False where no channel can be asked, so there is nothing to check by hand. */
export const canCheckForAppUpdates = appUpdateSource !== null

export const appUpdateChecker = createAppUpdateChecker({
  source: appUpdateSource,
  installedVersion: installedAppVersion,
  now: () => Date.now(),
  setTimer: (run, delayMs) => setTimeout(run, delayMs),
  clearTimer: (handle) => clearTimeout(handle),
  subscribeForeground: (onForeground) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        onForeground()
      }
    })
    return () => subscription.remove()
  },
  loadPreferences: loadAppUpdatePreferences,
  saveCheck: saveAppUpdateCheck,
  saveDismissedVersion: saveDismissedAppUpdateVersion
})

export function useAppUpdateState(): AppUpdateState {
  return useSyncExternalStore(appUpdateChecker.subscribe, appUpdateChecker.getSnapshot)
}

/** Opens the update the check found: the GitHub release (Android) or App Store (iOS). */
export function openAppUpdate(url: string): Promise<boolean> {
  return openExternalLink(url)
}
