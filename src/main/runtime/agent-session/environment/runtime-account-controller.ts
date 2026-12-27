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
  ManagedDataRoster
} from '../../../../shared/agent-accounts/managed-account-types'
import type {
  ApiProvider,
  ApiProviderSaveParams,
  ApiServiceParams,
  MagpieApiProviderImportParams,
  MagpieAccountImportParams,
  MagpieCodexAccountImportParams,
  OpenCodeProviderSettings
} from '../../../../shared/rpc-contract/accounts/accounts-params'
import {
  getManagedDataAccountService,
  type ManagedDataAccountService
} from '../../../managed-data-accounts/service'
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
import type { ManagedAccountNameProvider } from '../../../../shared/agent-accounts/managed-account-display-names'
import type {
  AccountsSnapshot,
  CodexRateLimitResetRpcResult,
  RuntimeAccountServices
} from './runtime-account-snapshots'
import {
  readRuntimeAccountSnapshot,
  readRuntimeAccountStreamSnapshot,
  readRuntimeDataAccountsSnapshot
} from './runtime-account-controller-snapshots'
import { subscribeRuntimeAccountControllerChanges } from './runtime-account-controller-subscription'
import { manageApiServices } from '../../../providers/accounts/api-service-runtime'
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
import {
  selectCodexForController,
  selectClaudeForController,
  type AccountSwitchStore
} from './runtime-manual-account-selection'
import {
  selectRuntimeAutomaticAccountForController,
  type AutomaticAccountTarget
} from './runtime-automatic-account-selection'

export type { AccountsSnapshot, CodexRateLimitResetRpcResult, RuntimeAccountServices }

export class RuntimeAccountController {
  private services: RuntimeAccountServices | null = null
  private commitMessageAgentEnvironment: CommitMessageAgentEnvironmentResolvers | null = null
  private readonly hostAccounts = new HostAccountLaunchEnvState(() => this.services !== null)

  constructor(
    private readonly onClaudeAccountSelected: ClaudeAccountSelectedHandler = async () => undefined,
    private readonly getStore?: () => AccountSwitchStore | null
  ) {}

  setServices = (services: RuntimeAccountServices) => (this.services = services)

  setCommitMessageAgentEnvironment = (resolvers: CommitMessageAgentEnvironmentResolvers) =>
    (this.commitMessageAgentEnvironment = resolvers)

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
    return readRuntimeAccountSnapshot(this.requireServices())
  }

  async getStreamSnapshot(): Promise<AccountsSnapshot> {
    return readRuntimeAccountStreamSnapshot(this.requireServices())
  }

  dataAccountsSnapshot(): ManagedDataRoster {
    return readRuntimeDataAccountsSnapshot()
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

  manageApiServices(params: ApiServiceParams) {
    return manageApiServices(this.requireServices(), params)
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

  addDataFromHome(...args: Parameters<ManagedDataAccountService['add']>) {
    return getManagedDataAccountService().add(...args)
  }

  selectData(...args: Parameters<ManagedDataAccountService['select']>) {
    return getManagedDataAccountService().select(...args)
  }

  removeData(...args: Parameters<ManagedDataAccountService['remove']>) {
    return getManagedDataAccountService().remove(...args)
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
  async selectClaude(
    accountId: string | null,
    options: ClaudeSelectionOptions = {}
  ): Promise<ClaudeAccountSelectResult> {
    return selectClaudeForController(
      this.requireServices(),
      this.onClaudeAccountSelected,
      this.getStore,
      accountId,
      options
    )
  }

  selectCodex(accountId: string | null): Promise<CodexRateLimitAccountsState> {
    return selectCodexForController(this.requireServices(), this.getStore, accountId)
  }

  selectCodexForTarget(
    accountId: string | null,
    target: CodexAccountSelectionTarget
  ): Promise<CodexRateLimitAccountsState> {
    return selectCodexForController(this.requireServices(), this.getStore, accountId, target)
  }

  selectAutomaticAccount = (provider: 'claude' | 'codex', target: AutomaticAccountTarget) =>
    selectRuntimeAutomaticAccountForController(
      this.requireServices(),
      provider,
      target,
      this.onClaudeAccountSelected,
      this.getStore
    )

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
    return subscribeRuntimeAccountControllerChanges(
      this.requireServices(),
      () => this.getStreamSnapshot(),
      this.getStore,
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
