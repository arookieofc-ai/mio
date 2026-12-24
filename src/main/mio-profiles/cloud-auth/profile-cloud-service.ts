import type {
  ConnectCurrentMioProfileResult,
  CreateCloudLinkedMioProfileArgs,
  CreateCloudLinkedMioProfileResult,
  MioProfileAuthStatus,
  SelectMioProfileOrgResult,
  SignOutCurrentMioProfileResult
} from '../../../shared/mio-profiles/mio-profiles'
import { ensureActiveMioProfile } from '../profile-index-store'
import { getMioCloudAuthConfig, isMioCloudDevAuthEnabled } from './profile-cloud-auth-config'
import {
  invalidateCloudSessionChanges,
  readCloudSession,
  signInCloudSession,
  signOutCloudSession
} from '../cloud-session/profile-cloud-session-owner'
import {
  createMioCloudProfile,
  exchangeMioCloudAuthCode,
  revokeMioCloudSession
} from './profile-cloud-client'
import { beginMioCloudPkceFlow, type MioCloudBrowserReturn } from './profile-cloud-pkce'
import { mioCloudCallbackOutcomeOf } from './profile-cloud-callback-page'
import { createCloudLinkedMioProfileRecord, unlinkMioProfileFromCloud } from './profile-cloud-index'
import { runWithFreshMioCloudSession } from '../cloud-session/profile-cloud-session-refresh'
import {
  connectDevMioCloudProfile,
  createDevCloudLinkedMioProfile,
  selectDevMioCloudOrg
} from './profile-cloud-dev-service'
import { getMioProfileAuthStatusFromProfile } from './profile-cloud-auth-status'
import { selectCloudOrg } from '../cloud-org/profile-cloud-org-selection'
import {
  endMioCloudSignInProgress,
  setMioCloudSignInLink,
  startMioCloudSignInProgress
} from './profile-cloud-sign-in-progress'
import { clearRelayRegionPreferenceCache } from '../../runtime/mobile-cloud-relay/region-selection/relay-region-preference'

import './profile-cloud-capability-refresh'
import {
  commitExchangedCloudSession,
  type CloudSessionCommitGuards
} from '../cloud-session/profile-cloud-session-commit'
import * as connectAttempts from './profile-cloud-connect-attempts'

function invalidateOutstandingCloudConnectAttempts(): number {
  const epoch = connectAttempts.supersedeCloudConnectAttempts()
  endMioCloudSignInProgress()
  return epoch
}

export function getCurrentMioProfileAuthStatus(userDataPath: string): MioProfileAuthStatus {
  return getMioProfileAuthStatusFromProfile(ensureActiveMioProfile(userDataPath), userDataPath)
}

export async function connectCurrentMioProfile(
  userDataPath: string,
  openBrowser: (url: string) => Promise<void>,
  mayCommit?: CloudSessionCommitGuards['mayCommit']
): Promise<ConnectCurrentMioProfileResult> {
  const active = ensureActiveMioProfile(userDataPath)
  if (isMioCloudDevAuthEnabled()) {
    const list = connectDevMioCloudProfile(active, userDataPath)
    return {
      status: 'connected',
      auth: getCurrentMioProfileAuthStatus(userDataPath),
      activeProfileId: list.activeProfileId,
      profiles: list.profiles
    }
  }

  const configState = getMioCloudAuthConfig()
  if (!configState.configured) {
    return {
      status: 'unconfigured',
      auth: getMioProfileAuthStatusFromProfile(active, userDataPath)
    }
  }

  const attempt = connectAttempts.beginCloudConnectAttempt()
  const browserWait = new AbortController()
  startMioCloudSignInProgress(attempt, () => browserWait.abort())
  let respondToBrowser: MioCloudBrowserReturn['respond'] | undefined
  const finish = (result: ConnectCurrentMioProfileResult): ConnectCurrentMioProfileResult => {
    respondToBrowser?.(mioCloudCallbackOutcomeOf(result))
    return result
  }
  try {
    const code = await beginMioCloudPkceFlow(configState.config, active.profile.id, {
      openBrowser,
      signal: browserWait.signal,
      onAuthorizeUrl: (link) => setMioCloudSignInLink(attempt, link)
    })
    respondToBrowser = code.respond
    // The browser came back, so its link is spent.
    setMioCloudSignInLink(attempt, null)
    if (connectAttempts.isCloudConnectAttemptSuperseded(attempt)) {
      return finish({ status: 'cancelled', auth: getCurrentMioProfileAuthStatus(userDataPath) })
    }
    const exchange = await exchangeMioCloudAuthCode(configState.config, {
      ...code,
      localProfileId: active.profile.id
    })
    const outcome = await commitExchangedCloudSession({
      config: configState.config,
      profileId: active.profile.id,
      userDataPath,
      attempt,
      exchange,
      guards: { mayCommit, signal: browserWait.signal }
    })
    if (outcome.status === 'cancelled') {
      return finish({ status: 'cancelled', auth: getCurrentMioProfileAuthStatus(userDataPath) })
    }
    if (outcome.status === 'refused') {
      return finish({
        status: 'failed',
        auth: getCurrentMioProfileAuthStatus(userDataPath),
        error: outcome.error
      })
    }
    return finish({
      status: 'connected',
      auth: getCurrentMioProfileAuthStatus(userDataPath),
      activeProfileId: outcome.list.activeProfileId,
      profiles: outcome.list.profiles
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (
      message === 'mio_cloud_auth_timeout' &&
      connectAttempts.isNewestCloudConnectAttempt(attempt)
    ) {
      return finish({ status: 'timed-out', auth: getCurrentMioProfileAuthStatus(userDataPath) })
    }
    if (
      message === 'mio_cloud_auth_timeout' ||
      message === 'mio_cloud_auth_denied' ||
      message === 'mio_cloud_auth_cancelled'
    ) {
      return finish({ status: 'cancelled', auth: getCurrentMioProfileAuthStatus(userDataPath) })
    }
    return finish({
      status: 'failed',
      auth: getCurrentMioProfileAuthStatus(userDataPath),
      error: message
    })
  } finally {
    endMioCloudSignInProgress(attempt)
  }
}

export async function signOutCurrentMioProfile(
  userDataPath: string
): Promise<SignOutCurrentMioProfileResult> {
  // Pending browser sign-ins must not relink after explicit sign-out.
  const signOutEpoch = invalidateOutstandingCloudConnectAttempts()
  const active = ensureActiveMioProfile(userDataPath)
  const configState = getMioCloudAuthConfig()
  const session = readCloudSession(active.profile.id, userDataPath)
  // Fence before network I/O so in-flight refreshes cannot save after sign-out.
  invalidateCloudSessionChanges(active.profile.id, userDataPath)
  if (!isMioCloudDevAuthEnabled() && configState.configured && session.status === 'found') {
    await revokeMioCloudSession(configState.config, session.session).catch(() => undefined)
  }
  if (connectAttempts.cloudConnectLinkEpoch() > signOutEpoch) {
    const current = ensureActiveMioProfile(userDataPath)
    return {
      status: 'signed-out',
      auth: getCurrentMioProfileAuthStatus(userDataPath),
      activeProfileId: current.index.activeProfileId,
      profiles: current.index.profiles
    }
  }
  signOutCloudSession(active.profile.id, userDataPath)
  const list = unlinkMioProfileFromCloud(active.profile.id, userDataPath)
  try {
    clearRelayRegionPreferenceCache(userDataPath)
  } catch {
    // A leftover latency cache must not fail the sign-out itself.
  }
  return {
    status: 'signed-out',
    auth: getCurrentMioProfileAuthStatus(userDataPath),
    activeProfileId: list.activeProfileId,
    profiles: list.profiles
  }
}

export async function createCloudLinkedMioProfile(
  userDataPath: string,
  args: CreateCloudLinkedMioProfileArgs,
  initialize?: (profileId: string) => void | Promise<void>
): Promise<CreateCloudLinkedMioProfileResult> {
  const active = ensureActiveMioProfile(userDataPath)
  const currentAuth = () => getCurrentMioProfileAuthStatus(userDataPath)
  try {
    if (isMioCloudDevAuthEnabled()) {
      const result = await createDevCloudLinkedMioProfile(active, userDataPath, args, initialize)
      if (result.status !== 'created') {
        return {
          status: 'reconnect-required',
          auth: getMioProfileAuthStatusFromProfile(active, userDataPath)
        }
      }
      return {
        status: 'created',
        auth: currentAuth(),
        ...result.list
      }
    }

    const configState = getMioCloudAuthConfig()
    if (!configState.configured) {
      return {
        status: 'unconfigured',
        auth: getMioProfileAuthStatusFromProfile(active, userDataPath)
      }
    }

    const operation = await runWithFreshMioCloudSession(
      configState.config,
      active,
      userDataPath,
      (session) => createMioCloudProfile(configState.config, session, args)
    )
    if (operation.status !== 'ok') {
      return { status: 'reconnect-required', auth: currentAuth() }
    }
    const created = operation.value
    const list = await createCloudLinkedMioProfileRecord(
      created.cloud,
      { name: args.name },
      userDataPath,
      (profileId) => signInCloudSession(profileId, userDataPath, created),
      initialize
    )
    return {
      status: 'created',
      auth: currentAuth(),
      ...list
    }
  } catch (error) {
    return {
      status: 'failed',
      auth: currentAuth(),
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function selectCurrentMioProfileOrg(
  userDataPath: string,
  orgId: string
): Promise<SelectMioProfileOrgResult> {
  const active = ensureActiveMioProfile(userDataPath)
  const currentAuth = () => getCurrentMioProfileAuthStatus(userDataPath)
  if (isMioCloudDevAuthEnabled()) {
    const result = selectDevMioCloudOrg(active, userDataPath, orgId)
    if (result.status !== 'updated') {
      return {
        status: 'reconnect-required',
        auth: getMioProfileAuthStatusFromProfile(active, userDataPath)
      }
    }
    return {
      status: 'selected',
      auth: currentAuth(),
      activeProfileId: result.list.activeProfileId,
      profiles: result.list.profiles
    }
  }

  const configState = getMioCloudAuthConfig()
  if (!configState.configured) {
    return {
      status: 'unconfigured',
      auth: getMioProfileAuthStatusFromProfile(active, userDataPath)
    }
  }
  try {
    const list = await selectCloudOrg({
      config: configState.config,
      active,
      userDataPath,
      orgId
    })
    if (!list) {
      return { status: 'reconnect-required', auth: currentAuth() }
    }
    return {
      status: 'selected',
      auth: currentAuth(),
      activeProfileId: list.activeProfileId,
      profiles: list.profiles
    }
  } catch (error) {
    return {
      status: 'failed',
      auth: currentAuth(),
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
