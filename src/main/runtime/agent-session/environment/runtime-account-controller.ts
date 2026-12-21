import {
  selectRuntimeClaudeAccount,
  type ClaudeSelectionOptions
} from './runtime-claude-account-selection'
import type {
  ClaudeAccountSelectedHandler,
  ClaudeAccountSelectResult,
  ClaudeAccountSignIn,
  ClaudeRateLimitAccountsState,
  ClaudeSignInRequest,
  CodexRateLimitAccountsState,
  ManagedDataAccountProvider,
  ManagedDataAccountsState
} from '../../../../shared/agent-accounts/managed-account-types'
import type {
  ApiProvider,
  ApiProviderSaveParams,
  MagpieApiProviderImportParams,
  MagpieAccountImportParams,
  MagpieCodexAccountImportParams,
  OpenCodeProviderSettings
} from '../../../../shared/rpc-contract/accounts/accounts-params'
import { getManagedDataAccountService } from '../../../managed-data-accounts/service'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import type {
  HostAccountSignInChannel,
  HostAccountSignInProvider,
  HostAccountSignInStatus
} from '../../../../shared/agent-accounts/host-account-sign-in-types'
import type { CodexResetCreditExpectedScope } from '../../../../shared/agent-accounts/codex/codex-reset-credit-scope'
import type { CommitMessageAgentEnvironmentResolvers } from '../../../text-generation/execution/commit-message-agent-environment'
import type { ClaudeAccountSelectionTarget } from '../../../claude-accounts/selection/runtime-selection'
import {
  hostAccountsManagedByDesktopMessage,
  type HostAccountLaunchEnv
} from '../../../../shared/agent-launch/startup/host-account-launch-env'
import type { HostClaudeProfileRefresh } from './host-claude-profile-refresh'
import { HostAccountLaunchEnvState } from './host-account-launch-env-state'
import { subscribeRuntimeAccountChanges } from './runtime-account-change-subscription'
import { readRuntimeAccountsSnapshot } from './runtime-account-snapshot'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { ManagedAccountNameProvider } from '../../../../shared/agent-accounts/managed-account-display-names'
import {
  readDataAccountsSnapshot,
  readStreamDataAccountsSnapshot,
  type AccountsSnapshot,
  type CodexRateLimitResetRpcResult,
  type RuntimeAccountServices
} from './runtime-account-snapshots'
import { importMagpieApiProviders } from '../../../providers/accounts/magpie-api-provider-import-service'
import { importMagpieCodexAccounts } from '../../../providers/accounts/magpie-codex-account-import-service'
import { importMagpieAccounts } from '../../../providers/accounts/magpie-account-import'
import {
  getCodexTerminalSwitchAccounts,
  selectRuntimeAccountForTerminal
} from './runtime-account-controller-terminal-selection'
import { consumeRuntimeCodexResetCredit } from './runtime-account-controller-codex-reset-credit'
import {
  refreshRuntimeAccountsForMobile,
  refreshRuntimeAccountsForMobileSubscriber
} from './runtime-account-controller-mobile-refresh'
import type { RateLimitService } from '../../../rate-limits/service/rate-limit-service'

export type {
  AccountsSnapshot,
  CodexRateLimitResetRpcResult,
  RuntimeAccountServices
} from './runtime-account-snapshots'

export class RuntimeAccountController {
  private services: RuntimeAccountServices | null = null
  private commitMessageAgentEnvironment: CommitMessageAgentEnvironmentResolvers | null = null
  private readonly hostAccounts = new HostAccountLaunchEnvState(() => this.services !== null)

  constructor(
    private readonly onClaudeAccountSelected: ClaudeAccountSelectedHandler = async () => undefined,
    private readonly getStore?: () => Pick<RuntimeStore, 'onSettingsChanged'> | null
  ) {}

  setServices(services: RuntimeAccountServices): void {
    this.services = services
  }

  setCommitMessageAgentEnvironment(resolvers: CommitMessageAgentEnvironmentResolvers): void {
    this.commitMessageAgentEnvironment = resolvers
  }

  getCommitMessageAgentEnvironment(): CommitMessageAgentEnvironmentResolvers | undefined {
    return this.commitMessageAgentEnvironment ?? this.hostAccounts.commitMessageAgentEnvironment()
  }

  /** Refused where this host has account services of its own: they already decide every launch. */
  setHostLaunchEnv(launchEnv: HostAccountLaunchEnv): void {
    this.hostAccounts.setHostLaunchEnv(launchEnv)
  }

  /** miod's store: starts from the last pushed env, so launches before a reconnect keep it. */
  restoreHostLaunchEnv(
    saved: HostAccountLaunchEnv | null,
    persist: (launchEnv: HostAccountLaunchEnv) => void | Promise<void>,
    options: { expectDesktopPush?: boolean; refreshClaudeProfile?: HostClaudeProfileRefresh } = {}
  ): void {
    this.hostAccounts.restoreHostLaunchEnv(saved, persist, options)
  }

  /** Before a launch for `agent` this host starts: the first account push, then a Claude refresh. */
  prepareHostAgentLaunch(agent: string | null | undefined): Promise<void> {
    return this.hostAccounts.prepareHostAgentLaunch(agent)
  }

  /** The desktop-selected account env for a process `agent` starts here; empty when none. */
  hostLaunchEnvFor(agent: string | null | undefined): Readonly<Record<string, string>> {
    return this.hostAccounts.hostLaunchEnvFor(agent)
  }

  /** Null where the desktop that owns this host's accounts polls usage instead (a WSL host). */
  usageRateLimits(): RateLimitService | null {
    return this.services?.rateLimits ?? null
  }

  /** Refuses where no poller would read a saved key, so a save is never reported for nothing. */
  requireUsageRateLimits(): RateLimitService {
    return this.requireServices().rateLimits
  }

  getClaudeConfigDirectory(target: ClaudeAccountSelectionTarget): string | null {
    return this.services?.claudeAccounts.getRuntimeConfigDir(target) ?? null
  }

  getClaudeAccountsSnapshot(): ClaudeRateLimitAccountsState {
    return this.requireServices().claudeAccounts.listAccounts()
  }

  getCodexTerminalSwitchAccounts(): Promise<CodexRateLimitAccountsState> {
    return getCodexTerminalSwitchAccounts(this.requireServices())
  }

  selectForTerminal(
    provider: 'claude' | 'codex',
    accountId: string,
    current: () => boolean
  ): Promise<void> {
    return selectRuntimeAccountForTerminal(this.requireServices(), provider, accountId, current)
  }

  async getSnapshot(): Promise<AccountsSnapshot> {
    return readRuntimeAccountsSnapshot(this.requireServices(), () => this.dataAccountsSnapshot())
  }

  async getStreamSnapshot(): Promise<AccountsSnapshot> {
    return readRuntimeAccountsSnapshot(this.requireServices(), () =>
      readStreamDataAccountsSnapshot()
    )
  }

  dataAccountsSnapshot(): Pick<AccountsSnapshot, 'opencode' | 'devin'> {
    return readDataAccountsSnapshot()
  }

  getApiProvider(provider: ApiProvider, accountId: string): Promise<OpenCodeProviderSettings> {
    const { claudeAccounts, codexAccounts } = this.requireServices()
    return (provider === 'claude' ? claudeAccounts : codexAccounts).getApiProvider(accountId)
  }

  saveApiProvider(params: ApiProviderSaveParams) {
    const { claudeAccounts, codexAccounts } = this.requireServices()
    return params.provider === 'codex'
      ? codexAccounts.saveApiProvider(params.settings, params.target)
      : selectRuntimeClaudeAccount(claudeAccounts, this.onClaudeAccountSelected, params)
  }

  async importMagpieApiProviders(params: MagpieApiProviderImportParams) {
    return importMagpieApiProviders(this.requireServices(), params)
  }

  async importMagpieCodexAccounts(params: MagpieCodexAccountImportParams) {
    return importMagpieCodexAccounts(this.requireServices(), params)
  }

  async importMagpieAccounts(params: MagpieAccountImportParams) {
    return importMagpieAccounts(this.requireServices(), params)
  }

  addDataFromHome(
    provider: ManagedDataAccountProvider,
    sourceDataHome: string,
    label: string
  ): Promise<ManagedDataAccountsState> {
    return getManagedDataAccountService().add(provider, sourceDataHome, label)
  }

  selectData(
    provider: ManagedDataAccountProvider,
    accountId: string | null
  ): Promise<ManagedDataAccountsState> {
    return getManagedDataAccountService().select(provider, accountId)
  }

  removeData(
    provider: ManagedDataAccountProvider,
    accountId: string
  ): Promise<ManagedDataAccountsState> {
    return getManagedDataAccountService().remove(provider, accountId)
  }

  addClaude(
    target?: ClaudeAccountSelectionTarget,
    copyLink = false
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.requireServices().claudeAccounts.addAccount(target, copyLink)
  }

  reauthenticateClaude(accountId: string, copyLink = false): Promise<ClaudeRateLimitAccountsState> {
    return this.requireServices().claudeAccounts.reauthenticateAccount(accountId, copyLink)
  }

  cancelClaudePendingLogin(): boolean {
    return this.requireServices().claudeAccounts.cancelPendingLogin()
  }

  waitForClaudeSignInLink(): Promise<string | null> {
    return this.requireServices().claudeAccounts.waitForSignInLink()
  }

  async refreshForMobile(): Promise<void> {
    return refreshRuntimeAccountsForMobile(this.requireServices())
  }

  async refreshForMobileSubscriber(): Promise<void> {
    return refreshRuntimeAccountsForMobileSubscriber(this.requireServices())
  }

  /** Desktop switches go through IPC and handle their own sessions; this path moves the others. */
  selectClaude(
    accountId: string | null,
    options: ClaudeSelectionOptions = {}
  ): Promise<ClaudeAccountSelectResult> {
    const { claudeAccounts } = this.requireServices()
    return selectRuntimeClaudeAccount(claudeAccounts, this.onClaudeAccountSelected, {
      ...options,
      accountId
    })
  }

  selectCodex(accountId: string | null): Promise<CodexRateLimitAccountsState> {
    return this.requireServices().codexAccounts.selectAccount(accountId)
  }

  selectCodexForTarget(
    accountId: string | null,
    target: CodexAccountSelectionTarget
  ): Promise<CodexRateLimitAccountsState> {
    return this.requireServices().codexAccounts.selectAccountForTarget(accountId, target)
  }

  async consumeCodexResetCredit(
    idempotencyKey: string,
    expectedScope: CodexResetCreditExpectedScope
  ): Promise<CodexRateLimitResetRpcResult> {
    return consumeRuntimeCodexResetCredit(this.requireServices(), idempotencyKey, expectedScope)
  }

  removeClaude(accountId: string): Promise<ClaudeRateLimitAccountsState> {
    return this.requireServices().claudeAccounts.removeAccount(accountId)
  }

  beginClaudeSignIn(request: ClaudeSignInRequest): Promise<ClaudeAccountSignIn> {
    return this.requireServices().claudeAccounts.beginSignIn(request)
  }

  finishClaudeSignIn(
    signIn: Omit<ClaudeAccountSignIn, 'configDir'>
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.requireServices().claudeAccounts.finishSignIn(signIn)
  }

  cancelClaudeSignIn(signIn: Omit<ClaudeAccountSignIn, 'configDir'>): Promise<void> {
    return this.requireServices().claudeAccounts.cancelSignIn(signIn)
  }

  /** Adds, or re-authenticates `accountId`, a host account whose login a client on another device finishes. */
  async runHostSignIn(
    provider: HostAccountSignInProvider,
    channel: HostAccountSignInChannel,
    accountId?: string
  ): Promise<Pick<HostAccountSignInStatus, 'claude' | 'codex'>> {
    const { claudeAccounts, codexAccounts } = this.requireServices()
    return provider === 'claude'
      ? { claude: await claudeAccounts.signInWithPastedCode(channel, accountId) }
      : { codex: await codexAccounts.signInWithDeviceCode(channel, accountId) }
  }

  removeCodex(accountId: string): Promise<CodexRateLimitAccountsState> {
    return this.requireServices().codexAccounts.removeAccount(accountId)
  }

  renameAccount(provider: ManagedAccountNameProvider, id: string, name: string | null) {
    const { claudeAccounts, codexAccounts } = this.requireServices()
    return (provider === 'claude' ? claudeAccounts : codexAccounts).renameAccount(id, name)
  }

  addCodexFromHome(
    sourceHome: string,
    target?: { runtime?: 'host' | 'wsl'; wslDistro?: string | null }
  ): Promise<CodexRateLimitAccountsState> {
    return this.requireServices().codexAccounts.addAccountFromHome(sourceHome, target)
  }

  addCodex(target?: {
    runtime?: 'host' | 'wsl'
    wslDistro?: string | null
  }): Promise<CodexRateLimitAccountsState> {
    return this.requireServices().codexAccounts.addAccount(target)
  }

  reauthenticateCodex(
    accountId: string,
    options?: { activateIfSelectionWasEmpty?: boolean }
  ): Promise<CodexRateLimitAccountsState> {
    return this.requireServices().codexAccounts.reauthenticateAccount(accountId, options)
  }

  cancelCodexPendingLogin(): Promise<boolean> {
    return this.requireServices().codexAccounts.cancelPendingLogin()
  }

  getCodexPendingLoginUrl(): string | null {
    return this.requireServices().codexAccounts.getPendingLoginUrl()
  }

  onChanged(listener: (snapshot: AccountsSnapshot) => void): () => void {
    return subscribeRuntimeAccountChanges(
      this.requireServices(),
      {
        stream: () => this.getStreamSnapshot(),
        dataAccounts: () => readStreamDataAccountsSnapshot(),
        watchOrder: (changed) =>
          this.getStore?.()?.onSettingsChanged?.((updates) => {
            if (updates.providerAccountOrder !== undefined) {
              changed()
            }
          })
      },
      listener
    )
  }

  private requireServices(): RuntimeAccountServices {
    if (!this.services) {
      throw new Error(
        this.hostAccounts.current
          ? hostAccountsManagedByDesktopMessage(this.hostAccounts.current.wslDistro)
          : 'Account services are not configured on this runtime'
      )
    }
    return this.services
  }
}
