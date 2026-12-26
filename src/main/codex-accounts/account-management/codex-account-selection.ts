import { isDeepStrictEqual } from 'node:util'
import { accountDistroKey } from '../../../shared/agent-accounts/runtime-selection'
import type {
  CodexManagedAccount,
  CodexRateLimitAccountsState,
  CodexSystemDefaultIdentity,
  HostAccountPickCause
} from '../../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { sortProviderAccountSummaries } from '../../../shared/agent-accounts/provider-account-order'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import type { Store } from '../../persistence/loading-store/store'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import type { CodexRuntimeHomeService } from '../runtime-home-service'
import {
  managedWslCodexHomePath,
  type CodexManagedHomePath
} from '../managed-homes/codex-managed-home-path'
import { managedApiProvider } from '../../providers/accounts/managed-api-provider'
import type { CodexConfigMirror } from '../managed-homes/codex-config-mirror'
import type { CodexAuthIdentity as ResolvedCodexIdentity } from '../credentials/codex-auth-identity'
import type { CodexAccountServiceLifecycle } from './codex-account-service-types'
import { toCodexManagedAccountSummary } from './codex-account-service-types'
import {
  normalizeManagedAccountDisplayName,
  withManagedAccountDisplayName
} from '../../../shared/agent-accounts/managed-account-display-names'
import {
  getCodexSelectionTargetForAccount,
  getSelectedCodexAccountIdForTarget,
  normalizeCodexRuntimeSelection,
  pruneInvalidCodexRuntimeSelection,
  removeCodexAccountIdFromSelection,
  setSelectedCodexAccountIdForTarget
} from './runtime-selection'
import {
  normalizeCodexAccountSelectionTarget,
  type CodexAccountSelectionTarget
} from '../../../shared/agent-accounts/codex/codex-selection-lane'
import { hostSystemDefaultUsageId } from '../../../shared/agent-accounts/host-system-default-usage'
import { adoptCodexManagedHomeIdentities } from './codex-managed-home-identity-adoption'

type CodexAccountSelectionDependencies = {
  store: Store
  rateLimits: RateLimitService
  runtimeHome: CodexRuntimeHomeService
  configMirror: CodexConfigMirror
  managedHomePaths: CodexManagedHomePath
  lifecycle: CodexAccountServiceLifecycle
  resolveSystemDefault: () => Promise<CodexSystemDefaultIdentity>
  /** Host homes only: `list` reads them without touching stopped WSL homes. */
  readIdentityFromHostHome: (
    managedHomePath: string,
    expectedAccountId: string
  ) => ResolvedCodexIdentity | Promise<ResolvedCodexIdentity>
  removeManagedHome: (candidatePath: string, expectedAccountId: string) => Promise<void>
  discardResetAttempts: (accountId: string) => Promise<void>
}

export class CodexAccountSelection {
  constructor(private readonly dependencies: CodexAccountSelectionDependencies) {}

  async list(): Promise<CodexRateLimitAccountsState> {
    this.normalizeActiveSelection()
    await this.adoptManagedHomeIdentities()
    return this.snapshot()
  }

  async snapshot(): Promise<CodexRateLimitAccountsState> {
    const settings = this.dependencies.store.getSettings()
    const accounts = settings.codexManagedAccounts.map((account) =>
      toCodexManagedAccountSummary(account, settings.managedAccountDisplayNames)
    )
    const selection = normalizeCodexRuntimeSelection(settings)
    return {
      accounts: sortProviderAccountSummaries(accounts, settings.providerAccountOrder?.codex),
      activeAccountId: selection.host,
      activeAccountIdsByRuntime: { host: selection.host, wsl: selection.wsl },
      systemDefault: await this.dependencies.resolveSystemDefault()
    }
  }

  requireAccount(accountId: string): CodexManagedAccount {
    const account = this.dependencies.store
      .getSettings()
      .codexManagedAccounts.find((entry) => entry.id === accountId)
    if (!account) {
      throw new Error('That Codex rate limit account no longer exists.')
    }
    return account
  }

  apiHome(accountId: string): string {
    const account = this.requireAccount(accountId)
    if (!account.apiAccount) {
      throw new Error('Expected a Codex API account.')
    }
    if (account.managedHomeRuntime === 'wsl') {
      return this.accountHome(account)
    }
    if (account.managedHomeRuntime !== 'host') {
      throw new Error('Invalid Codex API account location.')
    }
    return this.dependencies.managedHomePaths.assertHostOwnership(
      account.managedHomePath,
      accountId
    )
  }

  async remove(accountId: string): Promise<CodexRateLimitAccountsState> {
    const account = this.requireAccount(accountId)
    const home = this.accountHome(account)
    const settings = this.dependencies.store.getSettings()
    const previousSelection = normalizeCodexRuntimeSelection(settings)
    const nextSelection = removeCodexAccountIdFromSelection(previousSelection, accountId)
    const accountTarget = getCodexSelectionTargetForAccount(account)
    const selectionChanged = !isDeepStrictEqual(previousSelection, nextSelection)
    // Stop new launches first. Keep the row until the private files are gone so cleanup can be retried.
    if (selectionChanged) {
      this.saveSettings({
        activeCodexManagedAccountId: nextSelection.host,
        activeCodexManagedAccountIdsByRuntime: nextSelection
      })
      try {
        this.dependencies.runtimeHome.syncForCurrentSelection(accountTarget)
      } catch (error) {
        this.saveSettings({
          activeCodexManagedAccountId: previousSelection.host,
          activeCodexManagedAccountIdsByRuntime: previousSelection
        })
        throw error
      }
      if (accountTarget.runtime === 'host' && nextSelection.host === null) {
        this.dependencies.lifecycle.onHostSystemDefaultSelected?.()
      }
    }
    try {
      await this.dependencies.removeManagedHome(home, account.id)
    } finally {
      if (selectionChanged) {
        this.startQuotaRefresh(
          getSelectedCodexAccountIdForTarget(settings, accountTarget) === accountId
            ? accountId
            : undefined,
          accountTarget
        )
      }
    }
    const remaining = this.dependencies.store.getSettings()
    const names = withManagedAccountDisplayName(
      remaining.managedAccountDisplayNames,
      'codex',
      accountId,
      null
    )

    this.saveSettings({
      codexManagedAccounts: remaining.codexManagedAccounts.filter(
        (entry) => entry.id !== accountId
      ),
      ...(names ? { managedAccountDisplayNames: names } : {})
    })
    this.dependencies.rateLimits.evictInactiveCodexCache(accountId)
    try {
      await this.dependencies.discardResetAttempts(accountId)
    } catch (error) {
      // Removal already succeeded; retain the ledger's safety guards if cleanup fails.
      console.warn('[codex-accounts] Removed account, but credit ledger cleanup failed:', error)
    }
    return this.snapshot()
  }

  private accountHome(account: CodexManagedAccount): string {
    if (account.managedHomeRuntime !== 'wsl' && !parseWslUncPath(account.managedHomePath)) {
      return account.managedHomePath
    }
    const home = managedWslCodexHomePath(account)
    if (!home || process.platform !== 'win32') {
      throw new Error('The Codex home does not belong to this WSL account.')
    }
    return home
  }

  /** Names only; the account's record, home and selection stay untouched. */
  async rename(
    accountId: string,
    displayName: string | null
  ): Promise<CodexRateLimitAccountsState> {
    this.requireAccount(accountId)
    const names = withManagedAccountDisplayName(
      this.dependencies.store.getSettings().managedAccountDisplayNames,
      'codex',
      accountId,
      normalizeManagedAccountDisplayName(displayName)
    )
    if (names) {
      this.saveSettings({ managedAccountDisplayNames: names })
    }
    return this.snapshot()
  }

  async select(
    accountId: string | null,
    target?: CodexAccountSelectionTarget,
    by: HostAccountPickCause = 'person'
  ): Promise<CodexRateLimitAccountsState> {
    let effectiveTarget: CodexAccountSelectionTarget = target ?? { runtime: 'host' }
    if (accountId !== null) {
      const account = this.requireAccount(accountId)
      const accountTarget = getCodexSelectionTargetForAccount(account)
      const requestedTarget = normalizeCodexAccountSelectionTarget(target ?? accountTarget)
      const normalizedAccountTarget = normalizeCodexAccountSelectionTarget(accountTarget)
      if (
        requestedTarget.runtime !== normalizedAccountTarget.runtime ||
        (requestedTarget.wslDistro !== null &&
          accountDistroKey(requestedTarget.wslDistro) !==
            accountDistroKey(normalizedAccountTarget.wslDistro))
      ) {
        throw new Error('That Codex account belongs to a different runtime.')
      }
      if (account.apiAccount) {
        await managedApiProvider('codex', this.apiHome(accountId), accountId).assertReady()
      } else if (accountTarget.runtime === 'wsl') {
        await this.dependencies.managedHomePaths.assert(this.accountHome(account), account.id)
      }
      effectiveTarget = accountTarget
    }

    const previousSettings = this.dependencies.store.getSettings()
    const outgoingAccountId = getSelectedCodexAccountIdForTarget(previousSettings, effectiveTarget)
    const nextSelection = setSelectedCodexAccountIdForTarget(
      normalizeCodexRuntimeSelection(previousSettings),
      accountId,
      effectiveTarget,
      by
    )
    this.saveSettings({
      activeCodexManagedAccountId: nextSelection.host,
      activeCodexManagedAccountIdsByRuntime: nextSelection
    })
    try {
      if (effectiveTarget.runtime !== 'wsl') {
        await this.dependencies.configMirror.safeSyncToManagedHomes()
      }
      this.dependencies.runtimeHome.syncForCurrentSelection(effectiveTarget)
      if (
        accountId === null &&
        normalizeCodexAccountSelectionTarget(effectiveTarget).runtime === 'host'
      ) {
        this.dependencies.lifecycle.onHostSystemDefaultSelected?.()
      }
    } finally {
      // The saved selection stands even if sync throws; its usage must not stay the old account's.
      // Keep System default's last reading on its row, as an outgoing saved account's is kept.
      this.startQuotaRefresh(
        outgoingAccountId ?? hostSystemDefaultUsageId('codex', effectiveTarget),
        effectiveTarget
      )
    }
    return this.snapshot()
  }

  // Notify every window of changes made by the CLI, paired clients, or other windows.
  saveSettings(patch: Partial<GlobalSettings>): void {
    this.dependencies.store.updateSettings(patch, { notifyListeners: true })
  }

  // A `codex login` run inside a managed home swaps its account; label the row with what actually runs (#22284).
  private async adoptManagedHomeIdentities(): Promise<void> {
    const settings = this.dependencies.store.getSettings()
    await adoptCodexManagedHomeIdentities({
      accounts: settings.codexManagedAccounts,
      readIdentityFromHostHome: this.dependencies.readIdentityFromHostHome,
      saveSettings: (patch) => this.saveSettings(patch)
    })
  }

  private normalizeActiveSelection(): void {
    const settings = this.dependencies.store.getSettings()
    const selection = normalizeCodexRuntimeSelection(settings)
    const nextSelection = pruneInvalidCodexRuntimeSelection(
      selection,
      settings.codexManagedAccounts
    )
    if (isDeepStrictEqual(selection, nextSelection)) {
      return
    }
    this.dependencies.store.updateSettings({
      activeCodexManagedAccountId: nextSelection.host,
      activeCodexManagedAccountIdsByRuntime: nextSelection
    })
    if (selection.host !== null && nextSelection.host === null) {
      this.dependencies.lifecycle.onHostSystemDefaultSelected?.()
    }
  }

  private startQuotaRefresh(
    outgoingAccountId: string | null | undefined,
    target: CodexAccountSelectionTarget | undefined
  ): void {
    void this.dependencies.rateLimits
      .refreshForCodexAccountChange(outgoingAccountId, target)
      .catch((error) => {
        console.error('[codex-accounts] Quota refresh after account change failed:', error)
      })
  }
}
