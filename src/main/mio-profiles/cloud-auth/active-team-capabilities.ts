import { createVoidListenerSubscription } from '../../../shared/events/listener-set'
import { setAgentFullAccessPolicy } from '../../../shared/agent-launch/permissions/agent-full-access-policy'
import { agentCliPolicy, type AgentCliPolicy } from '../../../shared/updater/agent-cli-update-mode'
import {
  mioCapabilityDocumentMatchesOrg,
  type MioCloudCapabilities
} from '../../../shared/mio-profiles/mio-cloud-capabilities'
import {
  managesUpdates,
  MIO_CLOUD_TEAM_POLICY_FLAGS,
  getGoverningTeamCapabilities,
  type MioCloudTeamFeatureFlag
} from '../../../shared/mio-profiles/mio-cloud-team-policy'
import type { MioProfileSummary } from '../../../shared/mio-profiles/mio-profiles'
import type { MioCloudSession } from '../cloud-session/profile-cloud-session-store'
import { sessionBelongsToProfile } from '../cloud-session/profile-cloud-session-identity'

type ActiveTeamProfile = {
  root: string
  profile: MioProfileSummary
  session: Pick<MioCloudSession, 'identity' | 'capabilities' | 'organizations'> | undefined
  sessionRevision: number
}

let active: ActiveTeamProfile | undefined
let queued = false
const listeners = new Set<() => void>()

function getActiveCloudSession(): ActiveTeamProfile['session'] {
  const cloud = active?.profile.cloud
  const session = active?.session
  return cloud && session && sessionBelongsToProfile(session, cloud) ? session : undefined
}

export function getActiveTeamCapabilities(): MioCloudCapabilities | undefined {
  const session = getActiveCloudSession()
  return mioCapabilityDocumentMatchesOrg(session?.capabilities, active?.profile.cloud?.activeOrgId)
    ? getGoverningTeamCapabilities(session?.capabilities)
    : undefined
}

export function getActiveMioCloudCapabilities(): MioCloudCapabilities | undefined {
  return getActiveCloudSession()?.capabilities
}

export function getActivePolicyRefreshState(): 'governed' | 'member' | 'personal' | undefined {
  const session = getActiveCloudSession()
  if (!session) {
    return undefined
  }
  if (getActiveTeamCapabilities()) {
    return 'governed'
  }
  return session.organizations?.length || active?.profile.cloud?.activeOrgId ? 'member' : 'personal'
}

export function getActiveAgentCliPolicy(): AgentCliPolicy {
  const cloud = active?.profile.cloud
  const session = getActiveCloudSession()
  if (
    cloud &&
    session &&
    getActivePolicyRefreshState() === 'governed' &&
    session.identity?.cloudProfileId !== cloud.cloudProfileId
  ) {
    return 'pending'
  }
  const policy = agentCliPolicy({
    cloud,
    state: session ? 'connected' : 'reconnect-required',
    capabilities: session?.capabilities
  })
  return policy === 'auto' && managesUpdates(getActiveTeamCapabilities()?.teamPolicy)
    ? 'pending'
    : policy
}

let fence = { cloudIdentity: '', policyGeneration: 0 }
export function captureAgentCliPolicy() {
  return fence
}

function authorization() {
  return [
    getActivePolicyRefreshState(),
    getActiveAgentCliPolicy(),
    managesUpdates(getActiveTeamCapabilities()?.teamPolicy)
  ].join(':')
}

let publishedAuthorization = ''
export function checkTeamPolicyExpiry(): void {
  if (publishedAuthorization !== authorization()) {
    publishChange(publishedAuthorization)
  }
}

function publishChange(previous: string, reset = false) {
  const next = authorization()
  const cloud = active?.profile.cloud
  const cloudIdentity = JSON.stringify([
    active?.root,
    active?.profile.id,
    cloud?.userId,
    cloud?.cloudProfileId
  ])
  if (
    reset ||
    cloudIdentity !== fence.cloudIdentity ||
    previous !== next ||
    publishedAuthorization !== next
  ) {
    fence = { cloudIdentity, policyGeneration: fence.policyGeneration + 1 }
  }
  publishedAuthorization = next
  notify()
}

export function initializeActiveTeamProfile(
  root: string,
  profile: MioProfileSummary
): (session: MioCloudSession | undefined) => void {
  // Read at each use, so a rule that arrives or expires applies to the next launch and approval.
  setAgentFullAccessPolicy(() => isTeamFeatureBlocked(MIO_CLOUD_TEAM_POLICY_FLAGS.agentFullAccess))
  const candidate: ActiveTeamProfile = { root, profile, session: undefined, sessionRevision: 0 }
  active = candidate
  publishChange('', true)
  return (session) => {
    if (active === candidate && candidate.sessionRevision === 0) {
      observeActiveTeamSession(root, profile.id, session)
    }
  }
}

export function observeActiveTeamProfile(root: string, profile: MioProfileSummary): void {
  if (active?.root !== root) {
    return
  }
  const previous = authorization()
  if (active.profile.id !== profile.id) {
    active = { root, profile, session: undefined, sessionRevision: 0 }
  } else {
    active.profile = profile
  }
  publishChange(previous)
}

export function observeActiveTeamSession(
  root: string,
  profileId: string,
  session: MioCloudSession | undefined
): void {
  if (active?.root !== root || active.profile.id !== profileId) {
    return
  }
  const previous = authorization()
  active.session = session
    ? {
        identity: session.identity,
        capabilities: session.capabilities,
        organizations: session.organizations
      }
    : undefined
  active.sessionRevision++
  publishChange(previous, !session)
}

function notify(): void {
  if (queued || listeners.size === 0) {
    return
  }
  queued = true
  queueMicrotask(() => {
    queued = false
    for (const listener of listeners) {
      listener()
    }
  })
}

export const onTeamCapabilitiesInvalidated = createVoidListenerSubscription(listeners)

export function isActiveCloudFlagOff(flag: string): boolean {
  const flags = getActiveCloudSession()?.capabilities?.flags
  return (
    flags !== undefined && flags !== null && Object.hasOwn(flags, flag) && flags[flag] === false
  )
}

export function isTeamFeatureBlocked(flag: MioCloudTeamFeatureFlag): boolean {
  return getActiveTeamCapabilities()?.flags[flag] === false
}

export function onTeamFeatureBlockChanged(
  flag: MioCloudTeamFeatureFlag,
  listener: (blocked: boolean) => void
): () => void {
  let blocked = isTeamFeatureBlocked(flag)
  return onTeamCapabilitiesInvalidated(() => {
    const next = isTeamFeatureBlocked(flag)
    if (next !== blocked) {
      blocked = next
      listener(blocked)
    }
  })
}
