import type {
  OpenCodeProviderSave,
  OpenCodeProviderSettings
} from '../../shared/rpc-contract/accounts/opencode-provider-params'
import {
  managedApiProvider,
  type ApiProviderSource
} from '../providers/accounts/managed-api-provider'
import type {
  CodexRateLimitAccountsState,
  HostAccountPickCause
} from '../../shared/agent-accounts/managed-account-types'
import type { CodexRateLimitResetResult } from '../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CodexResetCreditExpectedScope } from '../../shared/agent-accounts/codex/codex-reset-credit-scope'
import type { CodexRuntimeHomeService } from './runtime-home-service'
import type { Store } from '../persistence/loading-store/store'
import type { RateLimitService } from '../rate-limits/service/rate-limit-service'
import type { CodexAccountSelectionTarget } from '../../shared/agent-accounts/codex/codex-selection-lane'
import { CodexAccountIdentity } from './credentials/codex-account-identity'
import { CodexConfigMirror } from './managed-homes/codex-config-mirror'
import { runCodexAccountLogin } from './login/codex-account-login-runner'
import { CodexManagedHomePath } from './managed-homes/codex-managed-home-path'
import { CodexManagedHomeLifecycle } from './managed-homes/codex-managed-home-lifecycle'
import { CodexResetCreditCoordinator } from './reset-credits/codex-reset-credit-coordinator'
import { CodexAccountSelection } from './account-management/codex-account-selection'
import { CodexAccountRegistration } from './account-management/codex-account-registration'
import { readCodexTerminalSwitchAccounts } from './codex-terminal-account-switch'
import type {
  CodexAccountAddTarget,
  CodexAccountReauthenticateOptions,
  CodexAccountServiceLifecycle,
  CodexResetCreditConsumeResult
} from './account-management/codex-account-service-types'
import { toCodexManagedAccountSummary } from './account-management/codex-account-service-types'
import type { HostAccountSignInChannel } from '../../shared/agent-accounts/host-account-sign-in-types'
import type { MagpieCodexAccountImportResult } from '../../shared/rpc-contract/accounts/magpie-codex-import'
import type { MagpieCodexAccountCandidate } from '../providers/accounts/magpie-codex-account-import'
import { importMagpieCodexAccounts as importMagpieCodexAccountsWithDependencies } from './account-management/codex-magpie-account-import'
import {
  recoverCodexLogins,
  registerCodexLogin,
  stageCodexLogin
} from './account-management/codex-imported-login'

export class CodexAccountService {
  // Serialize settings read-modify-write operations to prevent overlapping account changes losing updates.
  private mutationQueue: Promise<unknown> = Promise.resolve()
  private readonly renameListeners = new Set<() => void>()
  private cancelPendingCodexLogin: (() => Promise<boolean>) | null = null
  private pendingLoginUrl: string | null = null
  private readonly pendingLoginUrlListeners = new Set<(url: string | null) => void>()
  private openWslLoginUrl: ((url: string) => void) | null = null
  private readonly identity: CodexAccountIdentity
  private readonly configMirror: CodexConfigMirror
  private readonly managedHomePaths: CodexManagedHomePath
  private readonly managedHomes: CodexManagedHomeLifecycle
  private readonly resetCredits: CodexResetCreditCoordinator
  private readonly selection: CodexAccountSelection
  private readonly registration: CodexAccountRegistration
  private readonly pendingImports: Promise<void>

  constructor(
    private readonly store: Store,
    rateLimits: RateLimitService,
    private readonly runtimeHome: CodexRuntimeHomeService,
    lifecycle: CodexAccountServiceLifecycle = {}
  ) {
    this.managedHomePaths = new CodexManagedHomePath()
    this.managedHomes = new CodexManagedHomeLifecycle(this.managedHomePaths)
    this.identity = new CodexAccountIdentity((path, accountId) =>
      this.managedHomePaths.assert(path, accountId)
    )
    this.configMirror = new CodexConfigMirror(store, (path, accountId) =>
      this.managedHomePaths.assert(path, accountId)
    )
    this.resetCredits = new CodexResetCreditCoordinator({
      store,
      rateLimits,
      runtimeHome,
      managedHomePaths: this.managedHomePaths,
      serializeMutation: (operation) => this.serializeMutation(operation),
      getSnapshot: () => this.selection.snapshot(),
      toSummary: (account) =>
        toCodexManagedAccountSummary(account, store.getSettings().managedAccountDisplayNames)
    })
    this.selection = new CodexAccountSelection({
      store,
      rateLimits,
      runtimeHome,
      configMirror: this.configMirror,
      lifecycle,
      managedHomePaths: this.managedHomePaths,
      resolveSystemDefault: async () =>
        this.identity.resolveSystemDefault(await this.configMirror.readHostModelProvider()),
      readIdentityFromHostHome: (path, accountId) =>
        this.identity.readFromTrustedHome(
          this.managedHomePaths.assertHostOwnership(path, accountId)
        ),
      removeManagedHome: (path, accountId) => this.managedHomes.remove(path, accountId),
      discardResetAttempts: (accountId) => this.resetCredits.discardForRemovedAccount(accountId)
    })
    this.registration = new CodexAccountRegistration({
      store,
      rateLimits,
      runtimeHome,
      readIdentityFromHome: (path, accountId) => this.identity.readFromHome(path, accountId),
      selection: this.selection,
      configMirror: this.configMirror,
      managedHomePaths: this.managedHomePaths,
      managedHomes: this.managedHomes,
      login: (managedHomePath) => this.runCodexLogin(managedHomePath)
    })
    // Host homes finish within this tick; a WSL home's check runs in the distro, off the main thread.
    void this.configMirror.safeSyncToManagedHomes()
    this.pendingImports = this.serializeMutation(() =>
      recoverCodexLogins(store, this.managedHomePaths)
    ).catch(() => {
      console.warn('[codex-accounts] Could not check pending Magpie logins.')
    })
  }

  /** Expose runtime-home status without preparing a launch home. */
  get runtimeHomeService(): CodexRuntimeHomeService {
    return this.runtimeHome
  }

  private serializeMutation<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(fn, fn)
    this.mutationQueue = next.catch(() => {})
    return next
  }

  listAccounts = async (): Promise<CodexRateLimitAccountsState> => {
    await this.pendingImports
    return this.selection.list()
  }

  terminalSwitchAccounts = (): Promise<CodexRateLimitAccountsState> =>
    readCodexTerminalSwitchAccounts(this.selection, this.managedHomePaths, this.identity)

  async selectForTerminal(accountId: string, current: () => boolean): Promise<void> {
    await this.serializeMutation(async () => {
      if (current()) {
        await this.selection.select(accountId, { runtime: 'host' })
      }
    })
  }

  getApiProvider = (accountId: string): Promise<OpenCodeProviderSettings> =>
    managedApiProvider('codex', this.selection.apiHome(accountId), accountId).read()

  async saveApiProvider(
    input: OpenCodeProviderSave,
    target?: CodexAccountAddTarget,
    importSource?: ApiProviderSource
  ): Promise<CodexRateLimitAccountsState> {
    if (!importSource && !('label' in input && input.preserveSelection)) {
      await this.supersedePendingLogin()
    }
    return this.serializeMutation(() =>
      this.registration.saveApiProvider(input, target, importSource)
    )
  }

  async addAccount(target?: CodexAccountAddTarget): Promise<CodexRateLimitAccountsState> {
    await this.supersedePendingLogin()
    return this.serializeMutation(() => this.registration.add(target))
  }

  /** Adds a host account, or re-authenticates `accountId`, through a device code opened on another device. */
  async signInWithDeviceCode(
    channel: HostAccountSignInChannel,
    accountId?: string
  ): Promise<CodexRateLimitAccountsState> {
    await this.supersedePendingLogin()
    const login = (home: string): Promise<void> => this.runCodexLogin(home, channel)
    return this.serializeMutation(() =>
      accountId
        ? this.registration.reauthenticate(accountId, undefined, login)
        : this.registration.add({ runtime: 'host' }, login)
    )
  }

  cancelPendingLogin = async (): Promise<boolean> =>
    (await this.cancelPendingCodexLogin?.()) ?? false

  /** Pending sign-in link for late-joining renderers. */
  getPendingLoginUrl(): string | null {
    return this.pendingLoginUrl
  }

  /** Listeners live for the process lifetime; no teardown is returned. */
  onPendingLoginUrlChanged(listener: (url: string | null) => void): void {
    this.pendingLoginUrlListeners.add(listener)
  }

  /** The desktop supplies a WSL link opener; miod leaves it unset. */
  setWslLoginUrlOpener(opener: ((url: string) => void) | null): void {
    this.openWslLoginUrl = opener
  }

  private setPendingLoginUrl(url: string | null): void {
    // Suppress duplicate login-link broadcasts to every window.
    if (this.pendingLoginUrl === url) {
      return
    }
    this.pendingLoginUrl = url
    for (const listener of this.pendingLoginUrlListeners) {
      listener(url)
    }
  }

  // Cancel before queueing: abandoned logins hold the slot needed by later user account actions.
  // Background resets share the queue without superseding logins.
  private async supersedePendingLogin(): Promise<void> {
    if (await this.cancelPendingLogin()) {
      console.info('[codex-accounts] Cancelled a pending Codex login superseded by a new request.')
    }
  }

  /** Import credentials from a terminal login on a headless host. */
  async addAccountFromHome(
    sourceHome: string,
    target?: CodexAccountAddTarget
  ): Promise<CodexRateLimitAccountsState> {
    return this.serializeMutation(() => this.registration.addFromHome(sourceHome, target))
  }

  async importMagpieAccounts(
    candidates: readonly MagpieCodexAccountCandidate[],
    ignored: number,
    target?: CodexAccountAddTarget
  ): Promise<MagpieCodexAccountImportResult> {
    await this.supersedePendingLogin()
    return this.serializeMutation(() =>
      importMagpieCodexAccountsWithDependencies(
        {
          list: () => this.selection.snapshot(),
          save: async (candidate, accountTarget) => {
            const account = await stageCodexLogin(
              this.managedHomePaths,
              this.managedHomes,
              candidate,
              accountTarget
            )
            await registerCodexLogin(this.store, this.managedHomePaths, account)
          }
        },
        candidates,
        ignored,
        target
      )
    )
  }

  async reauthenticateAccount(
    accountId: string,
    options?: CodexAccountReauthenticateOptions
  ): Promise<CodexRateLimitAccountsState> {
    await this.supersedePendingLogin()
    return this.serializeMutation(() => this.registration.reauthenticate(accountId, options))
  }

  async removeAccount(accountId: string): Promise<CodexRateLimitAccountsState> {
    await this.supersedePendingLogin()
    return this.serializeMutation(() => this.selection.remove(accountId))
  }

  // Outside the mutation queue: a pending sign-in can hold it for minutes, and this
  // synchronous write touches no state a queued account change reads.
  renameAccount(
    accountId: string,
    displayName: string | null
  ): Promise<CodexRateLimitAccountsState> {
    const before = this.store.getSettings().managedAccountDisplayNames
    const state = this.selection.rename(accountId, displayName)
    // Account streams otherwise republish only on usage changes; an unchanged name writes nothing.
    if (this.store.getSettings().managedAccountDisplayNames !== before) {
      for (const listener of this.renameListeners) {
        listener()
      }
    }
    return state
  }

  /** Listeners live as long as their account stream subscription. */
  onAccountRenamed(listener: () => void): () => void {
    this.renameListeners.add(listener)
    return () => {
      this.renameListeners.delete(listener)
    }
  }

  async selectAccount(
    accountId: string | null,
    by: HostAccountPickCause = 'person'
  ): Promise<CodexRateLimitAccountsState> {
    await this.supersedePendingLogin()
    return this.serializeMutation(() => this.selection.select(accountId, undefined, by))
  }

  async selectAccountForTarget(
    accountId: string | null,
    target?: CodexAccountSelectionTarget,
    by: HostAccountPickCause = 'person'
  ): Promise<CodexRateLimitAccountsState> {
    await this.supersedePendingLogin()
    return this.serializeMutation(() => this.selection.select(accountId, target, by))
  }

  consumeRateLimitResetCredit(
    idempotencyKey: string,
    expectedScope: CodexResetCreditExpectedScope
  ): Promise<CodexResetCreditConsumeResult> {
    return this.resetCredits.consume(idempotencyKey, expectedScope)
  }

  async consumeCurrentRateLimitResetCredit(): Promise<CodexRateLimitResetResult> {
    return this.resetCredits.consumeCurrent()
  }

  private async runCodexLogin(
    managedHomePath: string,
    deviceChannel?: HostAccountSignInChannel
  ): Promise<void> {
    return runCodexAccountLogin(managedHomePath, deviceChannel, {
      openWslAuthUrl: this.openWslLoginUrl,
      setPendingLoginUrl: (url) => this.setPendingLoginUrl(url),
      setCancelPendingLogin: (cancel) => {
        this.cancelPendingCodexLogin = cancel
      }
    })
  }
}
