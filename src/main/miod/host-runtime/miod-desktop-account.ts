import type { MioAccountService } from '../../mio-profiles/mio-account-service'
import { readMioProfileListState } from '../../mio-profiles/profile-index-store'
import {
  cancelMioCloudSignIn,
  getMioCloudSignInProgress,
  onMioCloudSignInProgress
} from '../../mio-profiles/cloud-auth/profile-cloud-sign-in-progress'
import { onMioCloudSessionInvalidated } from '../../mio-profiles/cloud-session/profile-cloud-session-invalidation'
import type { MiodRelay } from '../miod-relay'

export const accountActions = [
  'profile-list',
  'auth-status',
  'auth-connect',
  'auth-progress',
  'auth-cancel',
  'auth-refresh',
  'auth-sign-out'
] as const

export function handleDesktopAccountAction(
  action: (typeof accountActions)[number],
  account?: MioAccountService
): unknown {
  if (!account) {
    throw new Error('Desktop account unavailable')
  }
  switch (action) {
    case 'profile-list':
      return readMioProfileListState().then((state) => ({ ...state, multiProfileUi: false }))
    case 'auth-status':
      return account.getAuthStatus()
    case 'auth-connect':
      if (getMioCloudSignInProgress()) {
        throw new Error('Sign-in already in progress')
      }
      return account.connect()
    case 'auth-progress':
      return getMioCloudSignInProgress()
    case 'auth-cancel':
      return cancelMioCloudSignIn()
    case 'auth-refresh':
      return account.refreshAuth()
    case 'auth-sign-out':
      cancelMioCloudSignIn()
      return account.signOut()
  }
}

export type DesktopAccountEvent =
  | { type: 'mio_desktop_relay_status'; detail: ReturnType<MiodRelay['status']> }
  | { type: 'mio_desktop_auth_progress'; progress: ReturnType<typeof getMioCloudSignInProgress> }
  | { type: 'mio_desktop_auth_changed' }

export function forwardDesktopAccountEvents(
  relay: MiodRelay | undefined,
  send: (event: DesktopAccountEvent) => void
): () => void {
  const stopStatus = relay?.onStatus((detail) => send({ type: 'mio_desktop_relay_status', detail }))
  const stopProgress = onMioCloudSignInProgress((progress) =>
    send({ type: 'mio_desktop_auth_progress', progress })
  )
  const stopInvalidation = onMioCloudSessionInvalidated(() =>
    send({ type: 'mio_desktop_auth_changed' })
  )
  return () => {
    stopStatus?.()
    stopProgress()
    stopInvalidation()
  }
}
