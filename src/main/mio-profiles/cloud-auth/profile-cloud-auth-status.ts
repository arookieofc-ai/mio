import type { MioProfileAuthStatus } from '../../../shared/mio-profiles/mio-profiles'
import type { ActiveMioProfileState } from '../profile-index-store'
import { getMioCloudAuthConfig, isMioCloudDevAuthEnabled } from './profile-cloud-auth-config'
import { readCloudSession } from '../cloud-session/profile-cloud-session-owner'
import { sessionBelongsToProfile } from '../cloud-session/profile-cloud-session-identity'

export function getMioProfileAuthStatusFromProfile(
  active: ActiveMioProfileState,
  userDataPath: string
): MioProfileAuthStatus {
  const configState = getMioCloudAuthConfig()
  const devAuthEnabled = isMioCloudDevAuthEnabled()
  const configured = configState.configured || devAuthEnabled
  const relayOrigin =
    configState.configured && process.env.MIO_SELF_HOSTED_URL
      ? configState.config.relayDirectorUrl
      : undefined
  const cloud = active.profile.cloud
  if (!cloud) {
    return {
      activeProfileId: active.profile.id,
      configured,
      state: configured ? 'local' : 'unconfigured',
      relayOrigin,
      persistence: 'none',
      setupMessage: configured ? undefined : configState.setupMessage
    }
  }

  const session = readCloudSession(active.profile.id, userDataPath)
  if (!configured) {
    return {
      activeProfileId: active.profile.id,
      configured: false,
      state: 'unconfigured',
      persistence: session.status === 'found' ? session.persistence : 'none',
      cloud,
      credentialError:
        session.status === 'decrypt-failed' || session.status === 'unreadable'
          ? session.error
          : undefined,
      setupMessage: configState.setupMessage
    }
  }
  if (session.status === 'found' && !sessionBelongsToProfile(session.session, cloud)) {
    return {
      activeProfileId: active.profile.id,
      configured,
      state: 'reconnect-required',
      relayOrigin,
      persistence: 'none',
      cloud,
      credentialError: 'The saved sign-in belongs to a different Mio account. Sign in again.'
    }
  }
  if (session.status === 'found') {
    return {
      activeProfileId: active.profile.id,
      configured,
      state: 'connected',
      relayOrigin,
      persistence: session.persistence,
      cloud,
      organizations: session.session.organizations,
      capabilities: session.session.capabilities
    }
  }

  return {
    activeProfileId: active.profile.id,
    configured,
    state: 'reconnect-required',
    relayOrigin,
    persistence: 'none',
    cloud,
    credentialError:
      session.status === 'decrypt-failed' || session.status === 'unreadable'
        ? session.error
        : undefined
  }
}
