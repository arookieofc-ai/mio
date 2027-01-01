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
import { hostAccountsManagedByDesktopMessage } from '../../../../shared/agent-launch/startup/host-account-launch-env'
import { HostAccountLaunchEnvState } from './host-account-launch-env-state'
import type { ManagedAccountNameProvider } from '../../../../shared/agent-accounts/managed-account-display-names'
import {
  readDataAccountsSnapshot,
  readStreamDataAccountsSnapshot,
  type AccountsSnapshot,
  type CodexRateLimitResetRpcResult,
  type RuntimeAccountServices
} from './runtime-account-snapshots'
import { readRuntimeAccountsSnapshot } from './runtime-account-snapshot'
import { subscribeRuntimeAccountChanges } from './runtime-account-change-subscription'
import { manageApiServices } from '../../../providers/accounts/api-service-runtime'
import { importMagpieApiProviders } from '../../../providers/accounts/magpie-api-provider-import-service'
import { importMagpieCodexAccounts } from '../../../providers/accounts/magpie-codex-account-import-service'
import { importMagpieAccounts } from '../../../providers/accounts/magpie-account-import'
import { consumeRuntimeCodexResetCredit } from './runtime-account-controller-codex-reset-credit'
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
  setHostLaunchEnv = this.hostAccounts.setHostLaunchEnv.bind(this.hostAccounts)
  /** miod's store: starts from the last pushed env, so launches before a reconnect keep it. */
  restoreHostLaunchEnv = this.hostAccounts.restoreHostLaunchEnv.bind(this.hostAccounts)
  /** Before a launch for `agent` this host starts: the first account push, then a Claude refresh. */
  prepareHostAgentLaunch = this.hostAccounts.prepareHostAgentLaunch.bind(this.hostAccounts)
  /** The desktop-selected account env for a process `agent` starts here; empty when none. */
  hostLaunchEnvFor = this.hostAccounts.hostLaunchEnvFor.bind(this.hostAccounts)

  /** Null where the desktop that owns this host's accounts polls usage instead (a WSL host). */
  usageRateLimits = (): RateLimitService | null => this.services?.rateLimits ?? null
  /** Refuses where no poller would read a saved key, so a save is never reported for nothing. */
  requireUsageRateLimits = (): RateLimitService => this.requireServices().rateLimits

  getClaudeConfigDirectory = (target: ClaudeAccountSelectionTarget): string | null =>
    this.services?.claudeAccounts.getRuntimeConfigDir(target) ?? null

  getClaudeAccountsSnapshot(): ClaudeRateLimitAccountsState {
    return this.requireServices().claudeAccounts.listAccounts()
  }

  getCodexTerminalSwitchAccounts = (): Promise<CodexRateLimitAccountsState> =>
    this.requireServices().codexAccounts.terminalSwitchAccounts()

  selectForTerminal(
    provider: 'claude' | 'codex',
    accountId: string,
    current: () => boolean
  ): Promise<void> {
    const { claudeAccounts, codexAccounts } = this.requireServices()
    return (provider === 'claude' ? claudeAccounts : codexAccounts).selectForTerminal(
      accountId,
      current
    )
  }

  getSnapshot = (): Promise<AccountsSnapshot> =>
    readRuntimeAccountsSnapshot(this.requireServices(), () => readDataAccountsSnapshot())

  getStreamSnapshot = (): Promise<AccountsSnapshot> =>
    readRuntimeAccountsSnapshot(this.requireServices(), readStreamDataAccountsSnapshot)

  dataAccountsSnapshot = (): ManagedDataRoster => readDataAccountsSnapshot()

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

  manageApiServices = (params: ApiServiceParams) =>
    manageApiServices(this.requireServices(), params)

  importMagpieApiProviders = (params: MagpieApiProviderImportParams) =>
    importMagpieApiProviders(this.requireServices(), params)

  importMagpieCodexAccounts = (params: MagpieCodexAccountImportParams) =>
    importMagpieCodexAccounts(this.requireServices(), params)

  importMagpieAccounts = (params: MagpieAccountImportParams) =>
    importMagpieAccounts(this.requireServices(), params)

  addDataFromHome = (...args: Parameters<ManagedDataAccountService['add']>) =>
    getManagedDataAccountService().add(...args)

  selectData = (...args: Parameters<ManagedDataAccountService['select']>) =>
    getManagedDataAccountService().select(...args)

  removeData = (...args: Parameters<ManagedDataAccountService['remove']>) =>
    getManagedDataAccountService().remove(...args)

  addClaude = (target?: ClaudeAccountSelectionTarget, copyLink = false) =>
    this.requireServices().claudeAccounts.addAccount(target, copyLink)

  reauthenticateClaude = (accountId: string, copyLink = false) =>
    this.requireServices().claudeAccounts.reauthenticateAccount(accountId, copyLink)

  cancelClaudePendingLogin = (): boolean =>
    this.requireServices().claudeAccounts.cancelPendingLogin()

  waitForClaudeSignInLink = (): Promise<string | null> =>
    this.requireServices().claudeAccounts.waitForSignInLink()

  private async refreshMobileAccounts(staleOnly: boolean): Promise<void> {
    const { rateLimits } = this.requireServices()
    await Promise.allSettled([
      staleOnly ? rateLimits.refreshIfStale() : rateLimits.refresh(),
      rateLimits.fetchInactiveClaudeAccountsOnOpen(),
      rateLimits.fetchInactiveCodexAccountsOnOpen()
    ])
  }

  refreshForMobile = (): Promise<void> => this.refreshMobileAccounts(false)
  refreshForMobileSubscriber = (): Promise<void> => this.refreshMobileAccounts(true)

  /** Desktop switches go through IPC and handle their own sessions; this path moves the others. */
  selectClaude = (
    accountId: string | null,
    options: ClaudeSelectionOptions = {}
  ): Promise<ClaudeAccountSelectResult> =>
    selectClaudeForController(
      this.requireServices(),
      this.onClaudeAccountSelected,
      this.getStore,
      accountId,
      options
    )

  selectCodex = (accountId: string | null): Promise<CodexRateLimitAccountsState> =>
    selectCodexForController(this.requireServices(), this.getStore, accountId)

  selectCodexForTarget = (
    accountId: string | null,
    target: CodexAccountSelectionTarget
  ): Promise<CodexRateLimitAccountsState> =>
    selectCodexForController(this.requireServices(), this.getStore, accountId, target)

  selectAutomaticAccount = (provider: 'claude' | 'codex', target: AutomaticAccountTarget) =>
    selectRuntimeAutomaticAccountForController(
      this.requireServices(),
      provider,
      target,
      this.onClaudeAccountSelected,
      this.getStore
    )

  consumeCodexResetCredit = (
    idempotencyKey: string,
    expectedScope: CodexResetCreditExpectedScope
  ): Promise<CodexRateLimitResetRpcResult> =>
    consumeRuntimeCodexResetCredit(this.requireServices(), idempotencyKey, expectedScope)

  removeClaude = (accountId: string) =>
    this.requireServices().claudeAccounts.removeAccount(accountId)

  beginClaudeSignIn = (request: ClaudeSignInRequest): Promise<ClaudeAccountSignIn> =>
    this.requireServices().claudeAccounts.beginSignIn(request)

  finishClaudeSignIn = (signIn: Omit<ClaudeAccountSignIn, 'configDir'>) =>
    this.requireServices().claudeAccounts.finishSignIn(signIn)

  cancelClaudeSignIn = (signIn: Omit<ClaudeAccountSignIn, 'configDir'>) =>
    this.requireServices().claudeAccounts.cancelSignIn(signIn)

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

  removeCodex = (accountId: string) => this.requireServices().codexAccounts.removeAccount(accountId)

  renameAccount(provider: ManagedAccountNameProvider, id: string, name: string | null) {
    const { claudeAccounts, codexAccounts } = this.requireServices()
    return (provider === 'claude' ? claudeAccounts : codexAccounts).renameAccount(id, name)
  }

  addCodexFromHome = (
    sourceHome: string,
    target?: { runtime?: 'host' | 'wsl'; wslDistro?: string | null }
  ) => this.requireServices().codexAccounts.addAccountFromHome(sourceHome, target)

  addCodex = (target?: { runtime?: 'host' | 'wsl'; wslDistro?: string | null }) =>
    this.requireServices().codexAccounts.addAccount(target)

  reauthenticateCodex = (accountId: string, options?: { activateIfSelectionWasEmpty?: boolean }) =>
    this.requireServices().codexAccounts.reauthenticateAccount(accountId, options)

  cancelCodexPendingLogin = (): Promise<boolean> =>
    this.requireServices().codexAccounts.cancelPendingLogin()

  getCodexPendingLoginUrl = (): string | null =>
    this.requireServices().codexAccounts.getPendingLoginUrl()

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
