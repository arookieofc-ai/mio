import { errorMessage } from '../../../shared/errors/error-message'
import type {
  MioProfileCloudSummary,
  MioProfileListState
} from '../../../shared/mio-profiles/mio-profiles'
import type { MioCloudAuthConfig } from '../cloud-auth/profile-cloud-auth-config'
import { revokeMioCloudSession } from '../cloud-auth/profile-cloud-client'
import {
  cloudConnectLinkEpoch,
  isCloudConnectAttemptSuperseded,
  markCloudConnectAttemptLinked
} from '../cloud-auth/profile-cloud-connect-attempts'
import { linkMioProfileToCloud } from '../cloud-auth/profile-cloud-index'
import { loadOrCreateProfileIndex, readProfileIndex } from '../profile-index-store'
import { getMioProfileIndexPath } from '../profile-storage-paths'
import type { MioCloudSessionExchangeResponse } from './profile-cloud-session-exchange'
import type { MioCloudSession, MioCloudSessionReadResult } from './profile-cloud-session-store'
import {
  readCloudSession,
  restoreCloudSession,
  sessionFromExchange,
  signInCloudSession
} from './profile-cloud-session-owner'

export type CloudAccountTransition = {
  /** The profile receiving the account, captured when the sign-in started. */
  profileId: string
  nextUserId: string
  /** The profile's account before the change; null when it has none. */
  currentUserId: string | null
}

export type CloudSessionCommitGuards = {
  /** Aborted when the person cancels; checked after the exchange, before anything is saved. */
  signal?: AbortSignal
  /** Refuse memory-only and plaintext saves instead of falling back to them. */
  requireSealedStorage?: boolean
  /** A reason this account may not replace the current one (for example, links it does not own). */
  mayCommit?: (transition: CloudAccountTransition) => string | null
  /** The link epoch when the sign-in began; a sign-out or another sign-in since then cancels it. */
  expectedLinkEpoch?: number
}

export type CloudSessionCommitOutcome =
  | { status: 'committed'; list: MioProfileListState }
  | { status: 'cancelled' }
  | { status: 'refused'; error: string }

type CommitArgs = {
  config: MioCloudAuthConfig
  profileId: string
  userDataPath: string
  attempt: number
  exchange: MioCloudSessionExchangeResponse
  guards?: CloudSessionCommitGuards
}

/** Installs an exchanged session as the profile's account in one recoverable step: on any failure
 * the previous session stays (or is put back) and the unused new one is revoked. */
export async function commitExchangedCloudSession(
  args: CommitArgs
): Promise<CloudSessionCommitOutcome> {
  let outcome: CloudSessionCommitOutcome | undefined
  try {
    outcome = installExchangedSession(args)
    return outcome
  } catch (error) {
    return { status: 'refused', error: errorMessage(error) }
  } finally {
    if (outcome?.status !== 'committed') {
      revokeInBackground(args.config, sessionFromExchange(args.exchange))
    }
  }
}

function installExchangedSession(args: CommitArgs): CloudSessionCommitOutcome {
  const { config, profileId, userDataPath, attempt, exchange, guards = {} } = args
  if (
    isCloudConnectAttemptSuperseded(attempt) ||
    guards.signal?.aborted ||
    (guards.expectedLinkEpoch !== undefined && cloudConnectLinkEpoch() !== guards.expectedLinkEpoch)
  ) {
    return { status: 'cancelled' }
  }
  const previousCloud = profileCloud(profileId, userDataPath)
  const refusal = guards.mayCommit?.({
    profileId,
    nextUserId: exchange.cloud.userId,
    currentUserId: previousCloud?.userId ?? null
  })
  if (refusal) {
    return { status: 'refused', error: refusal }
  }
  const replaced = readCloudSession(profileId, userDataPath)
  const previous = attributed(replaced, previousCloud)
  signInCloudSession(profileId, userDataPath, exchange, {
    requireSealed: guards.requireSealedStorage
  })
  let list: MioProfileListState
  try {
    list = linkMioProfileToCloud(profileId, exchange.cloud, userDataPath, exchange.capabilities)
  } catch (error) {
    const published = readPublishedList(profileId, userDataPath, exchange.cloud)
    if (!published) {
      restoreCloudSession(profileId, userDataPath, previous)
      throw error
    }
    // The index already names the new account, so finish the change; the artifact cleanup marker
    // keeps artifacts fenced until a later link completes it.
    console.warn('[mio-account] Account change finished with its cleanup pending')
    list = published
  }
  markCloudConnectAttemptLinked(attempt)
  if (replaced.status === 'found' && replaced.session.refreshToken !== exchange.refreshToken) {
    revokeInBackground(config, replaced.session)
  }
  return { status: 'committed', list }
}

function profileCloud(profileId: string, userDataPath: string): MioProfileCloudSummary | undefined {
  const profile = loadOrCreateProfileIndex(userDataPath).profiles.find((p) => p.id === profileId)
  if (!profile) {
    throw new Error('unknown_mio_profile')
  }
  return profile.cloud
}

// A restored session must carry the identity it had, or a later reader could take it for the new
// account's; one nobody can attribute is not restored.
function attributed(
  previous: MioCloudSessionReadResult,
  cloud: MioProfileCloudSummary | undefined
): MioCloudSessionReadResult {
  if (previous.status !== 'found' || previous.session.identity) {
    return previous
  }
  if (!cloud) {
    return { status: 'missing', persistence: 'none' }
  }
  const identity = { userId: cloud.userId, cloudProfileId: cloud.cloudProfileId }
  return { ...previous, session: { ...previous.session, identity } }
}

function readPublishedList(
  profileId: string,
  userDataPath: string,
  cloud: MioProfileCloudSummary
): MioProfileListState | null {
  try {
    const index = readProfileIndex(getMioProfileIndexPath(userDataPath))
    const linked = index?.profiles.find((profile) => profile.id === profileId)?.cloud
    return index &&
      linked?.userId === cloud.userId &&
      linked.cloudProfileId === cloud.cloudProfileId
      ? { activeProfileId: index.activeProfileId, profiles: index.profiles }
      : null
  } catch {
    return null
  }
}

// Best effort: a session nobody keeps should not stay live in the cloud's machine list.
function revokeInBackground(config: MioCloudAuthConfig, session: MioCloudSession): void {
  void Promise.resolve()
    .then(() => revokeMioCloudSession(config, session))
    .catch(() => console.warn('[mio-account] Could not revoke an unused sign-in'))
}
