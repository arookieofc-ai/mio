import { isDeepStrictEqual } from 'node:util'
import type {
  CodexManagedAccount,
  CodexRateLimitAccountsState,
  CodexSystemDefaultIdentity
} from '../../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { sortProviderAccountSummaries } from '../../../shared/agent-accounts/provider-account-order'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import type { Store } from '../../persistence/loading-store/store'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import type { CodexRuntimeHomeService } from '../runtime-home-service'
import type { CodexManagedHomePath } from '../managed-homes/codex-managed-home-path'
import { assertApiProviderReady } from '../../providers/accounts/native-api-provider'
import type { CodexConfigMirror } from '../managed-homes/codex-config-mirror'
import type { CodexAuthIdentity as ResolvedCodexIdentity } from '../credentials/codex-auth-identity'
import { codexAuthIdentityContradictsAccount } from '../credentials/codex-auth-identity'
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
    return {
      accounts: sortProviderAccountSummaries(accounts, settings.providerAccountOrder?.codex),
      activeAccountId: normalizeCodexRuntimeSelection(settings).host,
      activeAccountIdsByRuntime: normalizeCodexRuntimeSelection(settings),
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
    if (!account.apiAccount || account.managedHomeRuntime !== 'host') {
      throw new Error('Expected a Codex API account.')
    }
    return this.dependencies.managedHomePaths.assertHostOwnership(
      account.managedHomePath,
      accountId
    )
  }

  async remove(accountId: string): Promise<CodexRateLimitAccountsState> {
    const account = this.requireAccount(accountId)
    const settings = this.dependencies.store.getSettings()
    const nextAccounts = settings.codexManagedAccounts.filter((entry) => entry.id !== accountId)
    const previousSelection = normalizeCodexRuntimeSelection(settings)
    const nextSelection = removeCodexAccountIdFromSelection(previousSelection, accountId)
    const nextActiveId =
      settings.activeCodexManagedAccountId === accountId ? null : nextSelection.host
    const names = withManagedAccountDisplayName(
      settings.managedAccountDisplayNames,
      'codex',
      accountId,
      null
    )

    this.saveSettings({
      codexManagedAccounts: nextAccounts,
      activeCodexManagedAccountId: nextActiveId,
      activeCodexManagedAccountIdsByRuntime: nextSelection,
      ...(names ? { managedAccountDisplayNames: names } : {})
    })
    this.dependencies.runtimeHome.syncForCurrentSelection()
    // Why: refresh blanks active usage bars, so run it only if a lane's selection changed (#24942).
    const selectionChanged = !isDeepStrictEqual(
      previousSelection,
      normalizeCodexRuntimeSelection(this.dependencies.store.getSettings())
    )
    if (account.managedHomeRuntime === 'host' && nextSelection.host === null) {
      this.dependencies.lifecycle.onHostSystemDefaultSelected?.()
    }

    await this.dependencies.removeManagedHome(account.managedHomePath, account.id)
    this.dependencies.rateLimits.evictInactiveCodexCache(accountId)
    try {
      await this.dependencies.discardResetAttempts(accountId)
    } catch (error) {
      // Removal already succeeded; retain the ledger's safety guards if cleanup fails.
      console.warn('[codex-accounts] Removed account, but credit ledger cleanup failed:', error)
    }
    if (selectionChanged) {
      const accountTarget = getCodexSelectionTargetForAccount(account)
      this.startQuotaRefresh(
        getSelectedCodexAccountIdForTarget(settings, accountTarget) === accountId
          ? accountId
          : undefined,
        accountTarget
      )
    }
    return this.snapshot()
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
    target?: CodexAccountSelectionTarget
  ): Promise<CodexRateLimitAccountsState> {
    let effectiveTarget = target
    if (accountId !== null) {
      const account = this.requireAccount(accountId)
      const accountTarget = getCodexSelectionTargetForAccount(account)
      if (account.apiAccount) {
        assertApiProviderReady('codex', this.apiHome(accountId))
      }
      const requestedTarget = normalizeCodexAccountSelectionTarget(target ?? accountTarget)
      const normalizedAccountTarget = normalizeCodexAccountSelectionTarget(accountTarget)
      if (
        requestedTarget.runtime !== normalizedAccountTarget.runtime ||
        (requestedTarget.wslDistro !== null &&
          requestedTarget.wslDistro !== normalizedAccountTarget.wslDistro)
      ) {
        throw new Error('That Codex account belongs to a different runtime.')
      }
      effectiveTarget = accountTarget
    }

    const previousSettings = this.dependencies.store.getSettings()
    const outgoingAccountId = getSelectedCodexAccountIdForTarget(previousSettings, effectiveTarget)
    const nextSelection = setSelectedCodexAccountIdForTarget(
      normalizeCodexRuntimeSelection(previousSettings),
      accountId,
      effectiveTarget
    )
    this.saveSettings({
      activeCodexManagedAccountId:
        effectiveTarget?.runtime === 'wsl' ? nextSelection.host : accountId,
      activeCodexManagedAccountIdsByRuntime: nextSelection
    })
    try {
      await this.dependencies.configMirror.safeSyncToManagedHomes()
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
    const updates = new Map<string, ResolvedCodexIdentity>()
    await Promise.all(
      settings.codexManagedAccounts.map(async (account) => {
        // WSL homes are read over UNC, which can block when the distro is stopped.
        if (
          account.apiAccount ||
          account.managedHomeRuntime === 'wsl' ||
          parseWslUncPath(account.managedHomePath)
        ) {
          return
        }
        let identity: ResolvedCodexIdentity
        try {
          identity = await this.dependencies.readIdentityFromHostHome(
            account.managedHomePath,
            account.id
          )
        } catch {
          return
        }
        if (!identity.email || !codexAuthIdentityContradictsAccount(identity, account)) {
          return
        }
        console.warn(
          '[codex-accounts] Managed home holds a different Codex login; updating its label'
        )
        updates.set(account.id, identity)
      })
    )
    if (updates.size === 0) {
      return
    }
    const latestAccounts = this.dependencies.store.getSettings().codexManagedAccounts
    let changed = false
    const accounts = latestAccounts.map((account) => {
      const identity = updates.get(account.id)
      if (!identity?.email || !codexAuthIdentityContradictsAccount(identity, account)) {
        return account
      }
      changed = true
      return {
        ...account,
        email: identity.email,
        providerAccountId: identity.providerAccountId,
        workspaceLabel: identity.workspaceLabel,
        workspaceAccountId: identity.workspaceAccountId,
        updatedAt: Date.now()
      }
    })
    if (changed) {
      this.saveSettings({ codexManagedAccounts: accounts })
    }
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
