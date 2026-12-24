import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import {
  type MioCloudSignInProgress,
  type ConnectCurrentMioProfileResult,
  DEFAULT_LOCAL_MIO_PROFILE_ID,
  createDefaultLocalMioProfile
} from '../../../../../shared/mio-profiles/mio-profiles'
import { noopUnsubscribe } from '../web-storage'
import type { MioProfileApi } from '../../../../../shared/desktop-api/api/profiles/mio-profile-api'
import { invokeNative, isTauriNativeHost, listenNative } from '../../tauri-native-host'

function nativeAccount(): Partial<MioProfileApi> {
  if (!isTauriNativeHost()) {
    return {}
  }
  const call = <T>(action: string): Promise<T> =>
    invokeNative('mio_mobile_pairing', { request: { action } })
  let opening = false
  return {
    list: () => call('profile-list'),
    authStatus: () => call('auth-status'),
    onAuthStatusChanged: (callback) =>
      listenNative('mio:auth-changed', callback, { target: 'main' }),
    signInProgress: () => call('auth-progress'),
    onSignInProgressChanged: (callback) =>
      listenNative<MioCloudSignInProgress | null>(
        'mio:auth-progress',
        (progress) => {
          callback(progress)
          if (opening && progress?.link) {
            opening = false
            // The wait notice retains a copyable link if the system browser fails.
            void call<MioCloudSignInProgress | null>('auth-progress')
              .then(async (current) => {
                if (current?.link && current.link === progress.link) {
                  const { openAppHttpLink } =
                    await import('../../../lib/browser/navigation/app-http-link-open')
                  openAppHttpLink(current.link, { destination: 'system' })
                }
              })
              .catch(() => {})
          }
        },
        { target: 'main' }
      ),
    connectCurrent: async () => {
      opening = true
      try {
        return await call<ConnectCurrentMioProfileResult>('auth-connect')
      } finally {
        opening = false
      }
    },
    cancelSignIn: () => call('auth-cancel'),
    refreshAuth: () => call('auth-refresh'),
    signOutCurrent: () => call('auth-sign-out')
  }
}

export function createWebMioProfilesApi(): Partial<PreloadApi> {
  const webMioProfileAuthStatus = () =>
    Promise.resolve({
      activeProfileId: DEFAULT_LOCAL_MIO_PROFILE_ID,
      configured: false,
      state: 'unconfigured' as const,
      persistence: 'none' as const,
      setupMessage: 'Mio Cloud sign-in is not available in the browser fallback.'
    })
  return {
    mioProfiles: {
      list: () =>
        Promise.resolve({
          activeProfileId: DEFAULT_LOCAL_MIO_PROFILE_ID,
          profiles: [createDefaultLocalMioProfile(0)],
          multiProfileUi: false
        }),
      authStatus: webMioProfileAuthStatus,
      onAuthStatusChanged: () => noopUnsubscribe,
      onSignInProgressChanged: () => noopUnsubscribe,
      createLocal: () =>
        Promise.resolve({
          activeProfileId: DEFAULT_LOCAL_MIO_PROFILE_ID,
          profiles: [createDefaultLocalMioProfile(0)],
          profile: createDefaultLocalMioProfile(0)
        }),
      createCloudLinked: async () => ({
        status: 'unconfigured',
        auth: await webMioProfileAuthStatus()
      }),
      switchProfile: () => Promise.resolve({ status: 'already-active' }),
      transferProject: (args) =>
        Promise.resolve({
          status: 'duplicate-target',
          sourceProfileId: args.sourceProfileId,
          targetProfileId: args.targetProfileId,
          sourceRepoId: args.repoId,
          duplicateRepoId: args.repoId
        }),
      findProjectProfiles: async () => ({ projects: [] }),
      connectCurrent: async () => ({
        status: 'unconfigured',
        auth: await webMioProfileAuthStatus()
      }),
      signInProgress: async () => null,
      cancelSignIn: async () => {},
      refreshAuth: async () => ({
        status: 'unconfigured',
        auth: await webMioProfileAuthStatus()
      }),
      signOutCurrent: async () => ({
        status: 'signed-out',
        auth: await webMioProfileAuthStatus(),
        activeProfileId: DEFAULT_LOCAL_MIO_PROFILE_ID,
        profiles: [createDefaultLocalMioProfile(0)]
      }),
      selectOrg: async () => ({
        status: 'unconfigured',
        auth: await webMioProfileAuthStatus()
      }),
      orgMembersList: async () => ({ status: 'unconfigured' }),
      orgMemberInvite: async () => ({ status: 'unconfigured' }),
      orgInviteRevoke: async () => ({ status: 'unconfigured' }),
      orgMemberChangeRole: async () => ({ status: 'unconfigured' }),
      orgMemberRemove: async () => ({ status: 'unconfigured' }),
      // The browser client opens no desktop console window; Settings links straight to the web console.
      openCloudConsole: async () => ({ status: 'unconfigured' }),
      ...nativeAccount()
    }
  }
}
