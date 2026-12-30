import type { HostAccountSignInPhase } from './agent-accounts/host-account-sign-in-types'
import type { MioCloudOrgSummary } from './mio-profiles/mio-profiles'
import type { MioCapabilitySummary } from './mio-profiles/mio-cloud-capabilities'

/** Where the host saves its sign-in; sign-in is refused unless it is sealed. */
export type MioAccountStorage =
  | { kind: 'os-keychain' }
  /** Sealed with a key kept on the host; `warning` is shown at sign-in and in status. */
  | { kind: 'host-key'; warning: string }
  | { kind: 'refused'; reason: string }

/** The host's one Mio account as it reports it to a client. */
export type MioAccountServerStatus = {
  state: 'signed-in' | 'signed-out' | 'reconnect-required' | 'unconfigured'
  email?: string
  displayName?: string
  orgId?: string
  orgName?: string
  organizations?: MioCloudOrgSummary[]
  /** When Mio Cloud last confirmed the session (capability refresh), epoch ms. */
  lastConfirmedAt?: number
  /** Compact capability contract view for remote clients and CLI status output. */
  capabilitySummary?: MioCapabilitySummary
  /** Why the host signed out on its own, when it knows. */
  reason?: string
  storage: MioAccountStorage
}

/** `switch-account` replaces a signed-in account; `sign-in` is refused while one is signed in. */
export type MioAccountSignInIntent = 'sign-in' | 'switch-account'

export type MioAccountMachinePlatform = 'macos' | 'linux' | 'windows'

/** Everything the client needs to build the authorize link; the verifier stays on the host. */
export type MioAccountAuthorizeRequest = {
  authorizeEndpoint: string
  /** The client refuses when this is not its own Mio Cloud, before spending the single-use code. */
  authorizeOrigin: string
  clientId: string
  scope: string
  codeChallenge: string
  codeChallengeMethod: 'S256'
  state: string
  nonce: string
  localProfileId: string
  machineLabel: string
  machinePlatform: MioAccountMachinePlatform
  /** The page that shows a code to paste, for terminal and phone sign-ins. */
  hostedCodePageUrl: string
}

/** Approve in any browser: the person opens the link, checks the code matches, and approves;
 * the host learns of it from Mio Cloud, so nothing is copied back. */
export type MioAccountApprovalPrompt = {
  kind: 'approve-in-browser'
  verificationUrl: string
  /** Shown in the terminal and on the approval page, so the person can tell the two belong together. */
  userCode: string
  machineLabel: string
  expiresAt: number
}

// Why a fixed list: a paired computer sends this link and the phone opens it, so the phone can't take
// that computer's word for which site its Mio Cloud is.
// Why a prefix and not `new URL().origin`: React Native's URL reads parts with regexes, not a real
// parser. The computer always sends the normalized link, so its text starts with the origin and `/`.
// Keep in step with PRODUCTION_API_BASE_URL in profile-cloud-auth-config.ts if the sign-in host moves.
const MIO_CLOUD_SIGN_IN_PAGE_PREFIXES: readonly string[] = ['https://login.onorca.dev/']

/** Whether `url` is an https page of Mio Cloud's own sign-in site. */
export function isMioCloudSignInPage(url: string): boolean {
  return MIO_CLOUD_SIGN_IN_PAGE_PREFIXES.some((prefix) => url.startsWith(prefix))
}

export type MioAccountSignInPrompt = MioAccountAuthorizeRequest | MioAccountApprovalPrompt

export function isMioAccountApprovalPrompt(
  prompt: MioAccountSignInPrompt | undefined
): prompt is MioAccountApprovalPrompt {
  return prompt !== undefined && 'kind' in prompt && prompt.kind === 'approve-in-browser'
}

export type MioAccountSignInStatus = {
  flowId: string
  provider: MioAccountSignInIntent
  revision: number
  phase: HostAccountSignInPhase
  prompt?: MioAccountSignInPrompt
  error?: string
  account?: MioAccountServerStatus
}
