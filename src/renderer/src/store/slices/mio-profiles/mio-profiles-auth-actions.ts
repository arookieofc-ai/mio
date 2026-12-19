import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type {
  ConnectCurrentMioProfileResult,
  CreateCloudLinkedMioProfileResult,
  RefreshCurrentMioProfileAuthResult,
  SelectMioProfileOrgResult,
  SignOutCurrentMioProfileResult
} from '../../../../../shared/mio-profiles/mio-profiles'
import type { AppState } from '../../types'

export type MioProfilesAuthActions = {
  createCloudLinkedMioProfile: (args: {
    orgId?: string
    name?: string
  }) => Promise<CreateCloudLinkedMioProfileResult | null>
  connectCurrentMioProfile: () => Promise<ConnectCurrentMioProfileResult | null>
  refreshCurrentMioProfileAuth: () => Promise<RefreshCurrentMioProfileAuthResult | null>
  signOutCurrentMioProfile: () => Promise<SignOutCurrentMioProfileResult | null>
  selectMioProfileOrg: (orgId: string) => Promise<SelectMioProfileOrgResult | null>
}

export const createMioProfilesAuthActions: StateCreator<
  AppState,
  [],
  [],
  MioProfilesAuthActions
> = (set, get) => {
  let nextConnectAttempt = 0
  let appliedConnectAttempt = 0

  return {
    createCloudLinkedMioProfile: async (args) => {
      try {
        const result = await window.api.mioProfiles.createCloudLinked(args)
        set({
          mioProfileAuthStatus: result.auth,
          ...(result.status === 'created'
            ? {
                activeMioProfileId: result.activeProfileId,
                mioProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'created') {
          toast.success(
            translate('auto.store.slices.mio.profiles.319d7cf39b', 'Cloud profile created')
          )
        } else if (result.status === 'reconnect-required') {
          toast.error(
            translate('auto.store.slices.mio.profiles.d6e764e7db', 'Reconnect this profile')
          )
        } else if (result.status === 'failed') {
          toast.error(
            translate(
              'auto.store.slices.mio.profiles.f0c9e11a6d',
              'Failed to create cloud profile'
            ),
            { description: result.error }
          )
          // A profile whose local setup failed is still saved, so list it.
          void get().fetchMioProfiles()
        }
        return result
      } catch (err) {
        console.error('Failed to create Mio cloud profile:', err)
        toast.error(
          translate('auto.store.slices.mio.profiles.f0c9e11a6d', 'Failed to create cloud profile'),
          {
            description: err instanceof Error ? err.message : String(err)
          }
        )
        return null
      }
    },

    connectCurrentMioProfile: async () => {
      const attempt = ++nextConnectAttempt
      try {
        // Pending PKCE must not block retry; newer linked waits supersede older callbacks.
        const result = await window.api.mioProfiles.connectCurrent()
        if (attempt < appliedConnectAttempt) {
          return result
        }
        const alreadyConnected = get().mioProfileAuthStatus?.state === 'connected'
        set({
          mioProfileAuthStatus: result.auth,
          ...(result.status === 'connected'
            ? {
                activeMioProfileId: result.activeProfileId,
                mioProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'connected') {
          appliedConnectAttempt = attempt
          if (!alreadyConnected) {
            toast.success(
              translate('auto.store.slices.mio.profiles.9fcb07a796', 'Profile connected')
            )
          }
        } else if (result.status === 'unconfigured') {
          toast.error(
            translate(
              'auto.store.slices.mio.profiles.8b8fa73174',
              'Mio Cloud sign-in is not configured'
            ),
            {
              description: result.auth.setupMessage
            }
          )
        } else if (result.status === 'timed-out' && !alreadyConnected) {
          toast.error(
            translate('auto.store.slices.mio.profiles.signInTimedOut', 'Sign-in timed out')
          )
        } else if (
          result.status === 'failed' &&
          !alreadyConnected &&
          result.auth.state !== 'connected'
        ) {
          toast.error(
            translate('auto.store.slices.mio.profiles.33290e88ed', 'Failed to connect profile'),
            { description: result.error }
          )
        }
        return result
      } catch (err) {
        console.error('Failed to connect Mio profile:', err)
        if (attempt >= appliedConnectAttempt && get().mioProfileAuthStatus?.state !== 'connected') {
          toast.error(
            translate('auto.store.slices.mio.profiles.33290e88ed', 'Failed to connect profile'),
            {
              description: err instanceof Error ? err.message : String(err)
            }
          )
        }
        return null
      }
    },

    refreshCurrentMioProfileAuth: async () => {
      try {
        const result = await window.api.mioProfiles.refreshAuth()
        set({
          mioProfileAuthStatus: result.auth,
          ...(result.status === 'refreshed'
            ? {
                activeMioProfileId: result.activeProfileId,
                mioProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'reconnect-required') {
          toast.error(
            translate('auto.store.slices.mio.profiles.d6e764e7db', 'Reconnect this profile')
          )
        } else if (result.status === 'failed') {
          toast.error(
            translate(
              'auto.store.slices.mio.profiles.2f6c78a039',
              'Failed to refresh profile auth'
            ),
            { description: result.error }
          )
        }
        return result
      } catch (err) {
        console.error('Failed to refresh Mio profile auth:', err)
        toast.error(
          translate('auto.store.slices.mio.profiles.2f6c78a039', 'Failed to refresh profile auth'),
          {
            description: err instanceof Error ? err.message : String(err)
          }
        )
        return null
      }
    },

    signOutCurrentMioProfile: async () => {
      nextConnectAttempt += 1
      appliedConnectAttempt = nextConnectAttempt
      try {
        const result = await window.api.mioProfiles.signOutCurrent()
        set({
          activeMioProfileId: result.activeProfileId,
          mioProfiles: result.profiles,
          mioProfileAuthStatus: result.auth
        })
        if (result.auth.state !== 'connected') {
          toast.success(translate('auto.store.slices.mio.profiles.a37b5e6d37', 'Signed out of Mio'))
        }
        return result
      } catch (err) {
        console.error('Failed to sign out of Mio profile:', err)
        toast.error(translate('auto.store.slices.mio.profiles.83600521e7', 'Failed to sign out'), {
          description: err instanceof Error ? err.message : String(err)
        })
        return null
      }
    },

    selectMioProfileOrg: async (orgId) => {
      try {
        const result = await window.api.mioProfiles.selectOrg({ orgId })
        set({
          mioProfileAuthStatus: result.auth,
          ...(result.status === 'selected'
            ? {
                activeMioProfileId: result.activeProfileId,
                mioProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'reconnect-required') {
          toast.error(
            translate('auto.store.slices.mio.profiles.d6e764e7db', 'Reconnect this profile')
          )
        } else if (result.status === 'failed') {
          toast.error(
            translate('auto.store.slices.mio.profiles.76deec8f58', 'Failed to switch organization'),
            { description: result.error }
          )
        }
        return result
      } catch (err) {
        console.error('Failed to switch Mio profile org:', err)
        toast.error(
          translate('auto.store.slices.mio.profiles.76deec8f58', 'Failed to switch organization'),
          {
            description: err instanceof Error ? err.message : String(err)
          }
        )
        return null
      }
    }
  }
}
