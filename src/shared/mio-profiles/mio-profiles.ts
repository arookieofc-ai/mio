import './constants'
import { MIO_BROWSER_PARTITION } from '../browser/browser-session-partition'
import type { ExecutionHostId } from '../execution-host/execution-host'
import type { MioCloudCapabilities } from './mio-cloud-capabilities'

export const MIO_PROFILE_INDEX_SCHEMA_VERSION = 1
export const DEFAULT_LOCAL_MIO_PROFILE_ID = 'local-default'
export const DEFAULT_LOCAL_MIO_PROFILE_NAME = 'Personal'

export type MioProfileAvatar = {
  kind: 'initials'
  initials: string
  color: 'neutral'
}

export type MioProfileKind = 'local' | 'cloud-linked'

export type MioProfileCloudSummary = {
  cloudProfileId: string
  userId: string
  email: string
  displayName?: string
  activeOrgId?: string
  activeOrgName?: string
  linkedAt: number
  lastAgentCliLock?: {
    profileId: string
    userId: string
    cloudProfileId: string
    mode: 'not_governed' | 'member' | 'off' | 'remind' | 'auto' | 'unknown'
  }
  /** Persisted when a revoked/rejected session is cleared; cleared on sign-in or explicit sign-out. */
  unexpectedSignoutEventId?: string
}

export type MioCloudOrgSummary = {
  orgId: string
  name: string
  role?: string
}

export type { MioCloudCapabilities, MioCloudCapabilityFlags } from './mio-cloud-capabilities'

export type MioCloudSessionPersistence = 'none' | 'encrypted' | 'memory-only' | 'dev-plaintext'

export type MioProfileAuthState = 'local' | 'unconfigured' | 'connected' | 'reconnect-required'

export type MioProfileAuthStatus = {
  relayOrigin?: string
  activeProfileId: string
  configured: boolean
  state: MioProfileAuthState
  persistence: MioCloudSessionPersistence
  cloud?: MioProfileCloudSummary
  organizations?: MioCloudOrgSummary[]
  capabilities?: MioCloudCapabilities
  credentialError?: string
  setupMessage?: string
}

export type MioProfileSummary = {
  id: string
  name: string
  avatar: MioProfileAvatar
  kind: MioProfileKind
  createdAt: number
  updatedAt: number
  lastOpenedAt: number
  cloud?: MioProfileCloudSummary
}

export type MioProfileIndex = {
  schemaVersion: number
  activeProfileId: string
  profiles: MioProfileSummary[]
}

export type MioProfileListState = {
  activeProfileId: string
  profiles: MioProfileSummary[]
}

export type MioProfileListResult = MioProfileListState & {
  // Gate the multi-profile switcher; default builds use one-profile account menus.
  multiProfileUi: boolean
}

export type CreateLocalMioProfileArgs = {
  name?: string
}

export type CreateLocalMioProfileResult = MioProfileListState & {
  profile: MioProfileSummary
}

export type CreateCloudLinkedMioProfileArgs = {
  orgId?: string
  name?: string
}

export type SwitchMioProfileArgs = {
  profileId: string
}

export type SwitchMioProfileResult = {
  status: 'already-active' | 'relaunching'
}

export type TransferMioProfileProjectMode = 'move' | 'copy'

export type TransferMioProfileProjectArgs = {
  sourceProfileId: string
  targetProfileId: string
  repoId: string
  mode: TransferMioProfileProjectMode
}

export type FindMioProfileProjectsByPathArgs = {
  path: string
  connectionId?: string | null
  executionHostId?: ExecutionHostId | null
  excludeProfileId?: string | null
}

export type MioProfileProjectPresence = {
  profileId: string
  profileName: string
  profileKind: MioProfileKind
  repoId: string
  repoName: string
}

export type FindMioProfileProjectsByPathResult = {
  projects: MioProfileProjectPresence[]
}

export type TransferMioProfileProjectResult =
  | {
      status: 'transferred'
      mode: TransferMioProfileProjectMode
      sourceProfileId: string
      targetProfileId: string
      sourceRepoId: string
      targetRepoId: string
      targetProjectId: string | null
      willRelaunch?: boolean
    }
  | {
      status: 'duplicate-target'
      sourceProfileId: string
      targetProfileId: string
      sourceRepoId: string
      duplicateRepoId: string
    }

/** A sign-in in flight; `link` is set only while the browser has not answered yet. */
export type MioCloudSignInProgress = { link: string | null }

export type ConnectCurrentMioProfileResult =
  | {
      status: 'connected'
      auth: MioProfileAuthStatus
      activeProfileId: string
      profiles: MioProfileSummary[]
    }
  | {
      status: 'unconfigured'
      auth: MioProfileAuthStatus
    }
  | {
      status: 'cancelled'
      auth: MioProfileAuthStatus
    }
  | {
      status: 'timed-out'
      auth: MioProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: MioProfileAuthStatus
      error: string
    }

export type CreateCloudLinkedMioProfileResult =
  | {
      status: 'created'
      auth: MioProfileAuthStatus
      activeProfileId: string
      profiles: MioProfileSummary[]
      profile: MioProfileSummary
    }
  | {
      status: 'unconfigured' | 'reconnect-required'
      auth: MioProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: MioProfileAuthStatus
      error: string
    }

export type SignOutCurrentMioProfileResult = {
  status: 'signed-out'
  auth: MioProfileAuthStatus
  activeProfileId: string
  profiles: MioProfileSummary[]
}

export type SelectMioProfileOrgArgs = {
  orgId: string
}

export type SelectMioProfileOrgResult =
  | {
      status: 'selected'
      auth: MioProfileAuthStatus
      activeProfileId: string
      profiles: MioProfileSummary[]
    }
  | {
      status: 'unconfigured' | 'reconnect-required'
      auth: MioProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: MioProfileAuthStatus
      error: string
    }

export type RefreshCurrentMioProfileAuthResult =
  | {
      status: 'refreshed'
      auth: MioProfileAuthStatus
      activeProfileId: string
      profiles: MioProfileSummary[]
    }
  | {
      status: 'local' | 'unconfigured' | 'reconnect-required'
      auth: MioProfileAuthStatus
    }
  | {
      status: 'failed'
      auth: MioProfileAuthStatus
      error: string
    }

// Mirror the server’s fixed role enum so UI options cannot drift from accepted API values.
export type MioOrgRole = 'owner' | 'admin' | 'member'

export type MioOrgMember = {
  // Provisioned teammates without sign-in have no userId; disable mutations requiring that key.
  userId: string | null
  email: string
  displayName?: string
  role: MioOrgRole
}

export type MioOrgPendingInvite = {
  email: string
  role: MioOrgRole
  createdAt: number
}

export type MioOrgMembersRoster = {
  members: MioOrgMember[]
  pendingInvites: MioOrgPendingInvite[]
  viewerRole: MioOrgRole
  canManageMembers: boolean
}

export type MioProfileOrgMembersListArgs = {
  orgId: string
}

export type MioProfileOrgMemberInviteArgs = {
  orgId: string
  email: string
  role: MioOrgRole
}

export type MioProfileOrgInviteRevokeArgs = {
  orgId: string
  email: string
}

export type MioProfileOrgMemberChangeRoleArgs = {
  orgId: string
  userId: string
  role: MioOrgRole
}

export type MioProfileOrgMemberRemoveArgs = {
  orgId: string
  userId: string
}

export type MioProfileOrgMembersListResult =
  | { status: 'ok'; roster: MioOrgMembersRoster }
  | { status: 'unconfigured' | 'reconnect-required' }
  | { status: 'failed'; error: string }

export type MioOrgInviteConflictReason = 'already_member' | 'already_invited'
export type MioOrgMutationInvalidReason = 'cannot_change_own_role' | 'cannot_remove_self'

export type MioProfileOrgMemberMutationResult =
  | { status: 'ok' }
  | { status: 'unconfigured' | 'reconnect-required' | 'forbidden' | 'not-found' }
  | { status: 'conflict'; reason: MioOrgInviteConflictReason }
  | { status: 'invalid'; reason: MioOrgMutationInvalidReason }
  | { status: 'failed'; error: string }

export function createDefaultLocalMioProfile(now: number): MioProfileSummary {
  return {
    id: DEFAULT_LOCAL_MIO_PROFILE_ID,
    name: DEFAULT_LOCAL_MIO_PROFILE_NAME,
    avatar: { kind: 'initials', initials: 'P', color: 'neutral' },
    kind: 'local',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now
  }
}

function profilePartitionHash(value: string): string {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function getMioProfileBrowserPartitionSegment(profileId: string): string {
  const safe = profileId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'profile'
  return `${safe}-${profilePartitionHash(profileId)}`
}

export function getMioProfileBrowserDefaultPartition(profileId: string): string {
  if (profileId === DEFAULT_LOCAL_MIO_PROFILE_ID) {
    return MIO_BROWSER_PARTITION
  }
  return `persist:mio-profile-${getMioProfileBrowserPartitionSegment(profileId)}-browser-default`
}
