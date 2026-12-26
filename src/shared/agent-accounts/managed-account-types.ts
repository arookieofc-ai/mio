import type { CodexAccountSelectionTarget } from './codex/codex-selection-lane'
import type { ClaudeAccountSwitchRunningSessions } from './claude/claude-account-switch-settings'
import { isRecord } from '../validation/is-record'

export type HostAccountPickCause = 'person' | 'automatic'

export type HostAccountPick = {
  id: string | null
  by: HostAccountPickCause
  keep?: true
}

/** Valid persisted pick marker for the selected host account. */
export function normalizeHostAccountPick(
  raw: unknown,
  selectedHostId: string | null
): HostAccountPick | undefined {
  if (!isRecord(raw)) {
    return undefined
  }
  const { id, by, keep } = raw
  if (by !== 'person' && by !== 'automatic') {
    return undefined
  }
  if (id !== null && (typeof id !== 'string' || id.trim().length === 0)) {
    return undefined
  }
  if (keep !== undefined && keep !== true) {
    return undefined
  }
  if (id !== selectedHostId) {
    return undefined
  }
  return keep === true ? { id, by, keep: true } : { id, by }
}

export function withMatchingHostPick(
  host: string | null,
  wsl: Record<string, string | null>,
  hostPick: unknown
): { host: string | null; wsl: Record<string, string | null>; hostPick?: HostAccountPick } {
  const normalizedPick = normalizeHostAccountPick(hostPick, host)
  return normalizedPick ? { host, wsl, hostPick: normalizedPick } : { host, wsl }
}

export const nativeCliAccountProviders = ['copilot', 'grok'] as const
export type NativeCliAccountProvider = (typeof nativeCliAccountProviders)[number]
export const managedDataAccountProviders = [
  'opencode',
  'devin',
  'gemini',
  ...nativeCliAccountProviders
] as const
export type ManagedDataAccountProvider = (typeof managedDataAccountProviders)[number]
export type ManagedDataRoster = Partial<
  Record<ManagedDataAccountProvider, ManagedDataAccountsState>
>

export function isNativeCliAccountProvider(id: string): id is NativeCliAccountProvider {
  return id === 'copilot' || id === 'grok'
}

export const nativeCliHome = {
  copilot: 'COPILOT_HOME',
  grok: 'GROK_HOME',
  gemini: 'GEMINI_CLI_HOME'
} as const

export type ManagedDataAccountSummary = {
  id: string
  label: string
  integrations: string[]
  nativeIdentity?: string
  magpieGrokSubject?: string
  openCodeProvider?: true
  apiConfigDigest?: string
  apiServiceId?: string
  magpieSourceId?: string
  credentialKind?: 'oauth' | 'api' | 'session'
  needsSignIn?: true
  createdAt: number
}

export function isApiProfile(
  account: Pick<ManagedDataAccountSummary, 'openCodeProvider' | 'credentialKind'>
): boolean {
  return !!account.openCodeProvider || account.credentialKind === 'api'
}

export function isProviderApiAccount(account: {
  apiAccount?: true
  authMethod?: ClaudeManagedAccountSummary['authMethod']
}): boolean {
  return !!account.apiAccount || account.authMethod === 'api-key'
}

export type ManagedDataAccountsState = {
  accounts: ManagedDataAccountSummary[]
  activeAccountId: string | null
}

// Keep the old OpenCode store addressable by its sessions and visible while it is selected.
export function visibleDataAccounts(roster: ManagedDataRoster): ManagedDataRoster {
  const previous = roster.opencode
  if (!previous?.accounts.some((account) => account.magpieSourceId)) {
    return roster
  }
  const owners = new Map([
    ['github-copilot', roster.copilot],
    ['copilot', roster.copilot],
    ['google', roster.gemini],
    ['grok', roster.grok],
    ['devin', roster.devin]
  ])
  const accounts = previous.accounts.filter((account) => {
    if (
      !account.magpieSourceId ||
      account.id === previous.activeAccountId ||
      account.openCodeProvider ||
      account.integrations.length !== 1
    ) {
      return true
    }
    return !owners
      .get(account.integrations[0])
      ?.accounts.some(
        (native) =>
          native.magpieSourceId === account.magpieSourceId &&
          native.credentialKind === account.credentialKind
      )
  })
  return { ...roster, opencode: { ...previous, accounts } }
}

export type CodexManagedAccount = {
  id: string
  email: string
  apiAccount?: true
  apiServiceId?: string
  magpieSourceId?: string
  managedHomePath: string
  managedHomeRuntime?: 'host' | 'wsl'
  wslDistro?: string | null
  wslLinuxHomePath?: string | null
  providerAccountId?: string | null
  workspaceLabel?: string | null
  workspaceAccountId?: string | null
  createdAt: number
  updatedAt: number
  lastAuthenticatedAt: number
}

export type CodexManagedAccountSummary = {
  id: string
  email: string
  apiAccount?: true
  apiServiceId?: string
  magpieSourceId?: string
  /** The name the user gave this account; the email stays its sign-in identity. */
  displayName?: string
  managedHomeRuntime?: 'host' | 'wsl'
  wslDistro?: string | null
  providerAccountId?: string | null
  workspaceLabel?: string | null
  workspaceAccountId?: string | null
  createdAt: number
  updatedAt: number
  lastAuthenticatedAt: number
}

/** Read-only identity of real ~/.codex for system-default (activeAccountId:null) display/attribution; this path never writes it. */
export type CodexSystemDefaultIdentity = {
  /** True when ~/.codex/auth.json exists (signed in via a token file). */
  hasAuth: boolean
  /** 'oauth' = ChatGPT sign-in with an id token (has ChatGPT usage);
   *  'api-key' = env-key/custom provider (no ChatGPT usage);
   *  'none' = signed out or identity could not be resolved. */
  authKind: 'oauth' | 'api-key' | 'none'
  email: string | null
  providerAccountId: string | null
  workspaceLabel: string | null
}

export type CodexRateLimitAccountsState = {
  accounts: CodexManagedAccountSummary[]
  activeAccountId: string | null
  activeAccountIdsByRuntime?: CodexManagedAccountRuntimeSelection
  /** Host’s real ~/.codex identity; omitted where unresolved, such as per-distro WSL. */
  systemDefault?: CodexSystemDefaultIdentity
}

export type ManagedAccountRuntimeSelection = {
  host: string | null
  wsl: Record<string, string | null>
  hostPick?: HostAccountPick
}

export type CodexManagedAccountRuntimeSelection = ManagedAccountRuntimeSelection

export type ClaudeManagedAccount = {
  id: string
  email: string
  apiAccount?: true
  apiServiceId?: string
  magpieSourceId?: string
  managedAuthPath: string
  managedAuthRuntime?: 'host' | 'wsl'
  wslDistro?: string | null
  wslLinuxAuthPath?: string | null
  authMethod: 'subscription-oauth' | 'api-key' | 'unknown'
  organizationUuid?: string | null
  organizationName?: string | null
  createdAt: number
  updatedAt: number
  lastAuthenticatedAt: number
}

export type ClaudeMismatchedFolderLogin = {
  email: string
  organizationUuid: string | null
  organizationName: string | null
}

export type ClaudeManagedAccountSummary = {
  id: string
  email: string
  apiAccount?: true
  apiServiceId?: string
  magpieSourceId?: string
  /** The name the user gave this account; the email stays its sign-in identity. */
  displayName?: string
  managedAuthRuntime?: 'host' | 'wsl'
  wslDistro?: string | null
  authMethod: 'subscription-oauth' | 'api-key' | 'unknown'
  organizationUuid?: string | null
  organizationName?: string | null
  createdAt: number
  updatedAt: number
  lastAuthenticatedAt: number
  /** Its folder holds no login yet, e.g. an account saved by an older Mio; it needs a sign-in. */
  needsSignIn?: true
  /** Its folder holds a login for another identity; the saved account stays untouched until re-signed in. */
  mismatchedLogin?: ClaudeMismatchedFolderLogin
  /** Its folder holds no login, so its launches run on System default, signed in to it. */
  runsOnSystemDefault?: true
  /** The host folder its launches use; a legacy account's saved path may name an older one. */
  home?: string
}

/** A sign-in to a new account folder, or to a saved account's own when `accountId` is given. */
export type ClaudeSignInRequest = {
  accountId?: string
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

/** A sign-in in progress: `configDir` is the CLAUDE_CONFIG_DIR `claude auth login` runs against. */
export type ClaudeAccountSignIn = {
  accountId: string
  configDir: string
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

export type ClaudeRateLimitAccountsState = {
  accounts: ClaudeManagedAccountSummary[]
  activeAccountId: string | null
  activeAccountIdsByRuntime?: ClaudeManagedAccountRuntimeSelection
  /** The login System default holds, when the host can read it and accounts exist. */
  systemDefaultEmail?: string
  systemDefaultOrganizationUuid?: string
  /** The host folder System default launches use, when accounts exist. */
  systemDefaultHome?: string
  /** An older Mio's copy-based switching once wrote an account's login into System default. */
  systemDefaultMayBeCopied?: boolean
}

/** A Claude switch made over runtime RPC, e.g. from the phone. */
export type ClaudeAccountSelectionChange = {
  target: CodexAccountSelectionTarget
  before: { state: ClaudeRateLimitAccountsState; accountId: string | null }
  after: { state: ClaudeRateLimitAccountsState; accountId: string | null }
  /** The switching client's own choice for running sessions; absent, the host's setting decides. */
  runningSessions?: ClaudeAccountSwitchRunningSessions
  /** Nothing was selected: this answers the Ask a switch to this account left open. */
  answersAskFor?: string | null
  /** Opaque token from the Ask summary being answered so an older toast cannot answer a later switch. */
  answersAskId?: string
}

/** What a server did with its running Claude terminals when its account switched. */
export type ClaudeHostRunningSessionsMove = {
  /** Restarting on the new account, each resuming its conversation. */
  restarting: number
  /** Running Claude terminals that may still be on the previous account. */
  notMoved: number
  /** Of `notMoved`, those the server restarts when the same switch is sent again with `restart`. */
  canRestart?: number
  /** Identifies this Ask so only a reply to this exact toast can restart the sessions it counted. */
  askId?: string
  /** Of `restarting`, those starting a new conversation because the server doesn't know theirs. */
  fresh?: number
}

/** `runningSessions` is absent from older servers, and from hosts whose window moves its own. */
export type ClaudeAccountSelectResult = ClaudeRateLimitAccountsState & {
  runningSessions?: ClaudeHostRunningSessionsMove
}

/** Moves a host's running Claude sessions after a switch; a host without a window reports them. */
export type ClaudeAccountSelectedHandler = (
  change: ClaudeAccountSelectionChange
) => Promise<ClaudeHostRunningSessionsMove | undefined>

export type ClaudeManagedAccountRuntimeSelection = ManagedAccountRuntimeSelection
