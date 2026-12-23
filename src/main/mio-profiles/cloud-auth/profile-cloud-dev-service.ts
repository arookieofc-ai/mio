import type {
  CreateCloudLinkedMioProfileArgs,
  MioProfileListState
} from '../../../shared/mio-profiles/mio-profiles'
import type { ActiveMioProfileState } from '../profile-index-store'
import { createCloudLinkedMioProfileRecord, linkMioProfileToCloud } from './profile-cloud-index'
import { readCloudSession, signInCloudSession } from '../cloud-session/profile-cloud-session-owner'
import { createDevMioCloudSession } from './profile-cloud-dev-auth'

type DevCreateProfileResult =
  | {
      status: 'created'
      list: Awaited<ReturnType<typeof createCloudLinkedMioProfileRecord>>
    }
  | { status: 'reconnect-required' }

type DevMutationResult =
  | {
      status: 'updated'
      list: MioProfileListState
    }
  | { status: 'reconnect-required' }

export function connectDevMioCloudProfile(
  active: ActiveMioProfileState,
  userDataPath: string
): MioProfileListState {
  const session = createDevMioCloudSession({ localProfileId: active.profile.id })
  signInCloudSession(active.profile.id, userDataPath, session)
  return linkMioProfileToCloud(active.profile.id, session.cloud, userDataPath, session.capabilities)
}

export async function createDevCloudLinkedMioProfile(
  active: ActiveMioProfileState,
  userDataPath: string,
  args: CreateCloudLinkedMioProfileArgs,
  initialize?: (profileId: string) => void | Promise<void>
): Promise<DevCreateProfileResult> {
  if (readCloudSession(active.profile.id, userDataPath).status !== 'found') {
    return { status: 'reconnect-required' }
  }
  const session = createDevMioCloudSession({ orgId: args.orgId })
  const list = await createCloudLinkedMioProfileRecord(
    session.cloud,
    { name: args.name, capabilities: session.capabilities },
    userDataPath,
    (profileId) => signInCloudSession(profileId, userDataPath, session),
    initialize
  )
  return { status: 'created', list }
}

export function refreshDevMioCloudProfile(
  active: ActiveMioProfileState,
  userDataPath: string
): DevMutationResult {
  if (
    !active.profile.cloud ||
    readCloudSession(active.profile.id, userDataPath).status !== 'found'
  ) {
    return { status: 'reconnect-required' }
  }
  const session = createDevMioCloudSession({
    localProfileId: active.profile.id,
    cloudProfileId: active.profile.cloud.cloudProfileId,
    orgId: active.profile.cloud.activeOrgId
  })
  signInCloudSession(active.profile.id, userDataPath, session)
  return {
    status: 'updated',
    list: linkMioProfileToCloud(
      active.profile.id,
      session.cloud,
      userDataPath,
      session.capabilities
    )
  }
}

export function selectDevMioCloudOrg(
  active: ActiveMioProfileState,
  userDataPath: string,
  orgId: string
): DevMutationResult {
  if (
    !active.profile.cloud ||
    readCloudSession(active.profile.id, userDataPath).status !== 'found'
  ) {
    return { status: 'reconnect-required' }
  }
  const session = createDevMioCloudSession({
    localProfileId: active.profile.id,
    cloudProfileId: active.profile.cloud.cloudProfileId,
    orgId
  })
  signInCloudSession(active.profile.id, userDataPath, session)
  return {
    status: 'updated',
    list: linkMioProfileToCloud(
      active.profile.id,
      session.cloud,
      userDataPath,
      session.capabilities
    )
  }
}
