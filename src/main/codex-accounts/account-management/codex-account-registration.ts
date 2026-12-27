import type { OpenCodeProviderSave } from '../../../shared/rpc-contract/accounts/opencode-provider-params'
import {
  managedApiProvider,
  apiAccountUpdater,
  newApiAccountMetadata,
  type ApiProviderSource
} from '../../providers/accounts/managed-api-provider'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import type {
  CodexManagedAccount,
  CodexRateLimitAccountsState
} from '../../../shared/agent-accounts/managed-account-types'
import type { Store } from '../../persistence/loading-store/store'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import type { CodexRuntimeHomeService } from '../runtime-home-service'
import type { CodexAuthIdentity as ResolvedCodexIdentity } from '../credentials/codex-auth-identity'
import type {
  CodexAccountAddTarget,
  CodexAccountReauthenticateOptions,
  ManagedCodexHomeLocation
} from './codex-account-service-types'
import type { CodexAccountSelection } from './codex-account-selection'
import type { CodexConfigMirror } from '../managed-homes/codex-config-mirror'
import type { CodexManagedHomeLifecycle } from '../managed-homes/codex-managed-home-lifecycle'
import type { CodexManagedHomePath } from '../managed-homes/codex-managed-home-path'
import {
  getCodexSelectionTargetForAccount,
  getSelectedCodexAccountIdForTarget,
  normalizeCodexRuntimeSelection,
  restoreCodexHostPickAfterReauthentication,
  setSelectedCodexAccountIdForTarget
} from './runtime-selection'
import { hostSystemDefaultUsageId } from '../../../shared/agent-accounts/host-system-default-usage'
import { startCodexAccountQuotaRefresh } from './codex-account-quota-refresh'
import { replaceCodexAuth } from '../../codex/structured/launch/codex-auth-epoch'

type CodexAccountRegistrationDependencies = {
  store: Store
  rateLimits: RateLimitService
  runtimeHome: CodexRuntimeHomeService
  readIdentityFromHome: (
    managedHomePath: string,
    expectedAccountId: string
  ) => Promise<ResolvedCodexIdentity>
  selection: CodexAccountSelection
  configMirror: CodexConfigMirror
  managedHomePaths: CodexManagedHomePath
  managedHomes: CodexManagedHomeLifecycle
  login: (managedHomePath: string) => Promise<void>
}

const REAUTH_STAGING_DIR_NAME = '.orca-reauth-login'

export class CodexAccountRegistration {
  constructor(private readonly dependencies: CodexAccountRegistrationDependencies) {}

  async saveApiProvider(
    input: OpenCodeProviderSave,
    target?: CodexAccountAddTarget,
    importSource?: ApiProviderSource
  ): Promise<CodexRateLimitAccountsState> {
    const { store, managedHomes, selection } = this.dependencies
    if ('accountId' in input) {
      const account = selection.requireAccount(input.accountId)
      const update = apiAccountUpdater(account, importSource)
      await managedApiProvider('codex', selection.apiHome(input.accountId), input.accountId).save(
        input
      )
      selection.saveSettings({
        codexManagedAccounts: store.getSettings().codexManagedAccounts.map(update)
      })
      return selection.snapshot()
    }
    const id = randomUUID()
    if (target?.runtime === 'wsl' && !target.wslDistro?.trim()) {
      throw new Error('Choose a WSL distro before adding an API account.')
    }
    const home = await managedHomes.create(id, target ?? { runtime: 'host' })
    try {
      await managedApiProvider('codex', home.managedHomePath, id).save(input)
      const account: CodexManagedAccount = {
        ...home,
        id,
        ...newApiAccountMetadata(input.label, importSource)
      }
      if (!importSource && !input.preserveSelection) {
        return await this.publishAccount(account)
      }
      selection.saveSettings({
        codexManagedAccounts: [...store.getSettings().codexManagedAccounts, account]
      })
    } catch (error) {
      await managedHomes.removeUnlessUnproven(error, home.managedHomePath, id)
      throw error
    }
    return selection.snapshot()
  }

  async add(
    target?: CodexAccountAddTarget,
    login: (managedHomePath: string, accountId: string) => Promise<void> = this.dependencies.login
  ): Promise<CodexRateLimitAccountsState> {
    const accountId = randomUUID()
    const managedHome = await this.dependencies.managedHomes.create(accountId, target)
    const { managedHomePath } = managedHome
    try {
      await this.prepareManagedHomeForLogin(managedHomePath, accountId)
      await login(managedHomePath, accountId)
      return await this.persistCapturedAccount(accountId, managedHome)
    } catch (error) {
      await this.dependencies.managedHomes.removeUnlessUnproven(error, managedHomePath, accountId)
      throw error
    }
  }

  async addFromHome(
    sourceHome: string,
    target?: CodexAccountAddTarget
  ): Promise<CodexRateLimitAccountsState> {
    return this.add(target, (home, id) =>
      this.dependencies.managedHomes.importAuthFromHome(sourceHome, home, id)
    )
  }

  async reauthenticate(
    accountId: string,
    options?: CodexAccountReauthenticateOptions,
    login: (managedHomePath: string) => Promise<void> = this.dependencies.login
  ): Promise<CodexRateLimitAccountsState> {
    const account = this.dependencies.selection.requireAccount(accountId)
    if (account.apiAccount) {
      throw new Error('Edit this Codex API account to update its key.')
    }
    const managedHomePath =
      await this.dependencies.managedHomePaths.ensureForReauthentication(account)
    const accountTarget = getCodexSelectionTargetForAccount(account)
    const initialSettings = this.dependencies.store.getSettings()
    const selectedAccountId = getSelectedCodexAccountIdForTarget(initialSettings, accountTarget)
    // Capture activation intent before login; background polling can clear selection while OAuth is open.
    const activateAfterLogin =
      options?.activateIfSelectionWasEmpty === true && selectedAccountId === null

    await this.dependencies.configMirror.safeSyncIntoManagedHome(
      managedHomePath,
      undefined,
      account.id
    )
    await this.loginThroughStagingHome(managedHomePath, account.id, login)
    const identity = await this.dependencies.readIdentityFromHome(managedHomePath, account.id)
    if (!identity.email) {
      throw new Error('Codex login completed, but Mio could not resolve the account email.')
    }

    const settings = this.dependencies.store.getSettings()
    const now = Date.now()
    const updatedAccounts = settings.codexManagedAccounts.map((entry) =>
      entry.id === accountId
        ? {
            ...entry,
            email: identity.email!,
            providerAccountId: identity.providerAccountId,
            workspaceLabel: identity.workspaceLabel,
            workspaceAccountId: identity.workspaceAccountId,
            updatedAt: now,
            lastAuthenticatedAt: now
          }
        : entry
    )
    const activeSelection = setSelectedCodexAccountIdForTarget(
      restoreCodexHostPickAfterReauthentication(settings, initialSettings, activateAfterLogin),
      activateAfterLogin ? accountId : selectedAccountId,
      accountTarget,
      activateAfterLogin ? 'person' : undefined
    )

    // Restore this runtime's selection while retaining current validation of other runtimes.
    this.dependencies.selection.saveSettings({
      codexManagedAccounts: updatedAccounts,
      activeCodexManagedAccountId: activeSelection.host,
      activeCodexManagedAccountIdsByRuntime: activeSelection
    })
    try {
      if (accountTarget.runtime !== 'wsl') {
        await this.dependencies.configMirror.safeSyncToManagedHomes()
      }
      this.dependencies.runtimeHome.clearLastWrittenAuthJson(accountId)
      this.dependencies.runtimeHome.syncForCurrentSelection(accountTarget)
    } finally {
      // Reauthentication can change identity, so refresh quota without reusing the old account cache.
      startCodexAccountQuotaRefresh(this.dependencies.rateLimits, undefined, accountTarget)
    }
    return this.dependencies.selection.snapshot()
  }

  // `codex login` revokes and deletes the home's current auth first, so only a finished login may replace it (#10795).
  private async loginThroughStagingHome(
    managedHomePath: string,
    accountId: string,
    login: (managedHomePath: string) => Promise<void>
  ): Promise<void> {
    const stagingHomePath = join(managedHomePath, REAUTH_STAGING_DIR_NAME)
    await removeTree(stagingHomePath)
    await mkdir(stagingHomePath, { recursive: true })
    try {
      // Carry forced-workspace and credential-store settings into the login.
      await copyFile(join(managedHomePath, 'config.toml'), join(stagingHomePath, 'config.toml'))
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
    try {
      await login(stagingHomePath)
      await replaceCodexAuth(managedHomePath, () =>
        this.dependencies.managedHomes.importAuthFromHome(
          stagingHomePath,
          managedHomePath,
          accountId
        )
      )
    } finally {
      try {
        await removeTree(stagingHomePath)
      } catch (error) {
        console.warn('[codex-accounts] Failed to remove reauthentication staging home:', error)
      }
    }
  }

  private async prepareManagedHomeForLogin(
    managedHomePath: string,
    accountId: string
  ): Promise<void> {
    const canonicalConfig = await this.dependencies.configMirror.readForManagedHome(managedHomePath)
    this.dependencies.configMirror.assertOAuthAccountAddAllowed(canonicalConfig)
    await this.dependencies.configMirror.safeSyncIntoManagedHome(
      managedHomePath,
      canonicalConfig,
      accountId
    )
  }

  private async persistCapturedAccount(
    accountId: string,
    managedHome: ManagedCodexHomeLocation
  ): Promise<CodexRateLimitAccountsState> {
    const identity = await this.dependencies.readIdentityFromHome(
      managedHome.managedHomePath,
      accountId
    )
    if (!identity.email) {
      throw new Error('Codex login completed, but Mio could not resolve the account email.')
    }
    const now = Date.now()
    const account: CodexManagedAccount = {
      id: accountId,
      email: identity.email,
      ...managedHome,
      providerAccountId: identity.providerAccountId,
      workspaceLabel: identity.workspaceLabel,
      workspaceAccountId: identity.workspaceAccountId,
      createdAt: now,
      updatedAt: now,
      lastAuthenticatedAt: now
    }

    return this.publishAccount(account)
  }

  private async publishAccount(account: CodexManagedAccount): Promise<CodexRateLimitAccountsState> {
    const settings = this.dependencies.store.getSettings()
    const selection = normalizeCodexRuntimeSelection(settings)
    const targetSelection = getCodexSelectionTargetForAccount(account)
    this.dependencies.selection.saveSettings({
      codexManagedAccounts: [...settings.codexManagedAccounts, account],
      activeCodexManagedAccountId: targetSelection.runtime === 'host' ? account.id : selection.host,
      activeCodexManagedAccountIdsByRuntime: setSelectedCodexAccountIdForTarget(
        selection,
        account.id,
        targetSelection,
        'person'
      )
    })
    try {
      if (targetSelection.runtime !== 'wsl') {
        await this.dependencies.configMirror.safeSyncToManagedHomes()
      }
      this.dependencies.runtimeHome.clearLastWrittenAuthJson(account.id)
      this.dependencies.runtimeHome.syncForCurrentSelection(targetSelection)
    } catch (error) {
      // Restore settings before caller cleanup removes the failed account's home.
      this.dependencies.selection.saveSettings({
        codexManagedAccounts: settings.codexManagedAccounts,
        activeCodexManagedAccountId: settings.activeCodexManagedAccountId,
        activeCodexManagedAccountIdsByRuntime: settings.activeCodexManagedAccountIdsByRuntime
      })
      // Restore runtime auth to match the reverted persisted selection.
      try {
        this.dependencies.runtimeHome.syncForCurrentSelection(targetSelection)
      } catch (rollbackError) {
        console.warn(
          '[codex-accounts] Failed to restore runtime home during rollback:',
          rollbackError
        )
      }
      throw error
    }

    const outgoingAccountId = getSelectedCodexAccountIdForTarget(settings, targetSelection)
    // Cache outgoing usage without delaying the already-persisted account addition.
    startCodexAccountQuotaRefresh(
      this.dependencies.rateLimits,
      outgoingAccountId ?? hostSystemDefaultUsageId('codex', targetSelection),
      targetSelection
    )
    return this.dependencies.selection.snapshot()
  }
}
