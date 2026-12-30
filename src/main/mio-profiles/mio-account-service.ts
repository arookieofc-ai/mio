import type {
  ConnectCurrentMioProfileResult,
  CreateCloudLinkedMioProfileArgs,
  CreateCloudLinkedMioProfileResult,
  MioProfileAuthStatus,
  RefreshCurrentMioProfileAuthResult,
  SelectMioProfileOrgResult,
  SignOutCurrentMioProfileResult
} from '../../shared/mio-profiles/mio-profiles'
import { assertMioCapabilityForOrg } from '../../shared/mio-profiles/mio-capability-admission'
import {
  hasMioCapabilityContract,
  mioCapabilityContractChanged,
  MIO_CAPABILITY_KEYS
} from '../../shared/mio-profiles/mio-cloud-capabilities'
import { getProfileUserDataPath } from './profile-storage-paths'
import {
  connectCurrentMioProfile,
  createCloudLinkedMioProfile,
  getCurrentMioProfileAuthStatus,
  selectCurrentMioProfileOrg,
  signOutCurrentMioProfile
} from './cloud-auth/profile-cloud-service'
import { refreshCurrentMioProfileAuth } from './cloud-auth/profile-cloud-capability-refresh'
import { openMioCloudConsole } from './cloud-console/cloud-console-link'
import type {
  MioCloudConsoleOpenResult,
  MioCloudConsoleSection
} from '../../shared/mio-cloud-console'
import type { MioCloudAuthConfig } from './cloud-auth/profile-cloud-auth-config'
import { signInCurrentMioProfileWithCode } from './cloud-auth/profile-cloud-code-sign-in'
import type { MioCloudAuthorizationCode } from './cloud-auth/profile-cloud-pkce'
import type {
  CloudAccountTransition,
  CloudSessionCommitGuards
} from './cloud-session/profile-cloud-session-commit'

/** Side effects every account change must run, whichever caller (window or runtime RPC) made it. */
export type MioAccountLifecycleHooks = {
  /** After a sign-in, org change or capability refresh succeeds. */
  onAuthMutation?: () => void
  /** After `onAuthMutation`, for a completed sign-in only (never a refresh), even as the same account. */
  onSignedIn?: () => void
  /** Before sign-out touches the network, so nothing keeps running as the old account. */
  onBeforeSignOut?: () => void
  onAfterSignOut?: () => void
}

export type MioAccountServicePorts = {
  /** Hosts without a browser (miod) never start the loopback flow, so they pass a refusing opener. */
  openBrowser: (url: string) => Promise<void>
  userDataPath?: () => string
  networkDisabled?: () => boolean
  hooks?: MioAccountLifecycleHooks
  /** Links other features made under an account; while they exist, only that account may be
   * signed in (D5). */
  accountBoundLinks?: AccountBoundLinks
}

export type AccountBoundLinks = {
  /** The profile whose links these are; an account change for any other profile is refused. */
  profileId: () => string | null
  /** Why `nextUserId` may not become the account, or null. A link with no recorded owner belongs
   * to `profileUserId`, the profile's current account. */
  refusal: (nextUserId: string, profileUserId: string | null) => string | null
  /** The accounts the links belong to and the bots that hold them, for a page that warns before a move. */
  holders?: (profileUserId: string | null) => { ownerUserIds: string[]; botNames: string[] }
}

/** One Mio account per host; Electron-free so desktop and miod share it. */
export class MioAccountService {
  private readonly openBrowser: (url: string) => Promise<void>
  private readonly userDataPath: () => string
  private readonly hooks: MioAccountLifecycleHooks
  private readonly accountBoundLinks: AccountBoundLinks | undefined
  private readonly networkDisabled: () => boolean
  private readonly signOutListeners = new Set<() => void>()

  constructor(ports: MioAccountServicePorts) {
    this.openBrowser = ports.openBrowser
    this.userDataPath = ports.userDataPath ?? getProfileUserDataPath
    this.hooks = ports.hooks ?? {}
    this.accountBoundLinks = ports.accountBoundLinks
    this.networkDisabled = ports.networkDisabled ?? (() => false)
  }

  private assertNetworkEnabled(): void {
    if (this.networkDisabled()) {
      throw new Error('mio_account_network_disabled')
    }
  }

  /** Checked against the exchanged identity right before an account is committed. */
  private readonly mayCommit = (transition: CloudAccountTransition): string | null => {
    const links = this.accountBoundLinks
    if (!links) {
      return null
    }
    if (links.profileId() !== transition.profileId) {
      return 'The Mio profile changed during sign-in. Try again.'
    }
    return links.refusal(transition.nextUserId, transition.currentUserId)
  }

  getAuthStatus(): MioProfileAuthStatus {
    return getCurrentMioProfileAuthStatus(this.userDataPath())
  }

  /** What a sign-in's approval page shows before it moves this host to another account: the
   *  account it was on, and who its bots' links belong to. */
  signInContext(): {
    previous: { userId: string; email: string } | null
    links: { ownerUserIds: string[]; botNames: string[] } | null
  } {
    const cloud = this.getAuthStatus().cloud
    const previous = cloud ? { userId: cloud.userId, email: cloud.email } : null
    const links = this.accountBoundLinks?.holders?.(previous?.userId ?? null) ?? null
    return { previous, links: links && links.ownerUserIds.length > 0 ? links : null }
  }

  async connect(): Promise<ConnectCurrentMioProfileResult> {
    const result = await connectCurrentMioProfile(
      this.userDataPath(),
      this.openBrowser,
      this.mayCommit
    )
    if (result.status === 'connected') {
      this.hooks.onAuthMutation?.()
      this.hooks.onSignedIn?.()
    }
    return result
  }

  /** Finishes a sign-in whose browser leg ran on another device. */
  async signInWithCode(
    config: MioCloudAuthConfig,
    code: MioCloudAuthorizationCode,
    guards: Pick<
      CloudSessionCommitGuards,
      'signal' | 'requireSealedStorage' | 'expectedLinkEpoch'
    > = {}
  ): Promise<ConnectCurrentMioProfileResult> {
    const result = await signInCurrentMioProfileWithCode(this.userDataPath(), config, code, {
      ...guards,
      mayCommit: this.mayCommit
    })
    if (result.status === 'connected') {
      this.hooks.onAuthMutation?.()
      this.hooks.onSignedIn?.()
    }
    return result
  }

  async createCloudLinked(
    args: CreateCloudLinkedMioProfileArgs,
    initialize?: (profileId: string) => void | Promise<void>
  ): Promise<CreateCloudLinkedMioProfileResult> {
    const result = await createCloudLinkedMioProfile(this.userDataPath(), args, initialize)
    if (result.status === 'created') {
      this.hooks.onAuthMutation?.()
    }
    return result
  }

  openConsole(section: MioCloudConsoleSection): Promise<MioCloudConsoleOpenResult> {
    return openMioCloudConsole(this.userDataPath(), section, this.openBrowser)
  }

  async refreshAuth(options?: {
    notifyUnchanged?: boolean
  }): Promise<RefreshCurrentMioProfileAuthResult> {
    const previous = options?.notifyUnchanged === false ? this.getAuthStatus() : undefined
    const result = await refreshCurrentMioProfileAuth(this.userDataPath())
    if (result.status === 'refreshed' && (!previous || authPolicyChanged(previous, result.auth))) {
      this.hooks.onAuthMutation?.()
    }
    return result
  }

  async selectOrg(orgId: string): Promise<SelectMioProfileOrgResult> {
    this.assertNetworkEnabled()
    const auth = this.getAuthStatus()
    if (auth.state === 'connected' && hasMioCapabilityContract(auth.capabilities)) {
      assertMioCapabilityForOrg(
        auth.capabilities,
        MIO_CAPABILITY_KEYS.organization,
        auth.cloud?.activeOrgId
      )
    }
    const result = await selectCurrentMioProfileOrg(this.userDataPath(), orgId)
    if (result.status === 'selected') {
      this.hooks.onAuthMutation?.()
    }
    return result
  }

  /** Every sign-out, whichever caller (window or runtime RPC) made it. */
  onSignOutStarted(listener: () => void): () => void {
    this.signOutListeners.add(listener)
    return () => {
      this.signOutListeners.delete(listener)
    }
  }

  async signOut(): Promise<SignOutCurrentMioProfileResult> {
    this.assertNetworkEnabled()
    for (const listener of this.signOutListeners) {
      listener()
    }
    this.hooks.onBeforeSignOut?.()
    return signOutCurrentMioProfile(this.userDataPath()).finally(this.hooks.onAfterSignOut)
  }
}

function authPolicyChanged(previous: MioProfileAuthStatus, next: MioProfileAuthStatus): boolean {
  return (
    previous.cloud?.activeOrgId !== next.cloud?.activeOrgId ||
    previous.state !== next.state ||
    JSON.stringify(previous.capabilities?.flags) !== JSON.stringify(next.capabilities?.flags) ||
    JSON.stringify(previous.capabilities?.teamPolicy) !==
      JSON.stringify(next.capabilities?.teamPolicy) ||
    mioCapabilityContractChanged(previous.capabilities, next.capabilities)
  )
}
