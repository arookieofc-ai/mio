import { useEffect, useMemo, useRef, useState } from 'react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { withManagedAccountDisplayNames } from '../../../../../shared/agent-accounts/managed-account-display-names'
import type { CodexConfigSyncStatus } from '../../../../../shared/agent-accounts/codex/codex-config-sync-types'
import { useObservedAccountPlans } from './use-observed-account-plans'
import { useAccountsPaneRoster } from './use-accounts-pane-roster'
import { useAppStore } from '../../../store/index'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { getProviderAccountsOwnerKey } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { getAccountsClaudeSearchEntries } from './accounts-claude-search'
import {
  getAccountsCodexSearchEntries,
  getAccountsCursorSearchEntries,
  getAccountsGrokSearchEntries,
  getAccountsAntigravitySearchEntries,
  getAccountsLocationSearchEntries,
  getAccountsMiniMaxSearchEntries,
  getAccountsOpencodeSearchEntries,
  getAccountsZcodePlanSearchEntries
} from './accounts-search'
import { getRemoteAccountsPaneScope } from '../../provider-accounts/provider-account-scope'
import { ProviderHostScopeControl } from '../../provider-accounts/ProviderHostScopeControl'
import { SettingsSectionStack } from '../section-layout/SettingsSectionStack'
import { matchesSettingsSearch } from '../search/settings-search'
import { getCodexAccountAuthWarning } from '../../../../../shared/agent-accounts/codex/codex-account-auth-warning'
import { getCodexConfigSyncWarning } from './codex/codex-config-sync-warning'
import {
  getProviderAccountActiveIdForView,
  providerAccountMatchesView
} from '../../provider-accounts/provider-account-visibility'
import { GrokAccountsSection } from './providers/GrokAccountsSection'
import { AntigravityAccountsSection } from './providers/AntigravityAccountsSection'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { CursorAccountsSection } from './providers/CursorAccountsSection'
import { ZcodePlanAccountsSection } from './usage/ZcodePlanAccountsSection'
import type {
  AccountsPaneProps,
  AccountsPaneSectionModel,
  ProviderAccountAction,
  RemoveAccountTarget
} from './accounts-pane-types'
import { useAccountRowRenameSelection } from './account-row-rename'
import { EMPTY_WSL_DISTROS, getSelectedAccountRuntime } from './scope/accounts-pane-runtime'
import { getRuntimeSentenceLabel } from '../../../lib/provider-accounts/account-runtime-label'
import { watchCodexConfigSyncStatus } from '../../../runtime/provider-accounts/codex-config-sync-observer'
import { createAccountsPaneRunners } from './accounts-pane-account-actions'
import { renderAccountsLocationSection } from './scope/accounts-pane-location-section'
import { isSystemDefaultActive } from './scope/system-default-lanes'
import { renderClaudeAccountsSection } from './claude/accounts-pane-claude-section'
import { renderCodexAccountsSection } from './codex/accounts-pane-codex-section'
import { renderOpenCodeAccountsSection } from './providers/accounts-pane-opencode-section'
import { MiniMaxAccountsSection } from './usage/MiniMaxAccountsSection'
import { useUsageHostSettings } from './usage/use-usage-host-settings'
import { ManagedDataAccountsSection } from './providers/ManagedDataAccountsSection'
import { renderAccountsRemovalDialogs } from './accounts-pane-removal-dialogs'
import { useApiAccountEditor } from './providers/api-account-editor'
import { AccountsPaneRemoteRosterNotice } from './accounts-pane-remote-roster-notice'
import { AutomaticAccountSwitchingSection } from './accounts-pane-automatic-switch-section'

export function AccountsPane({
  settings,
  updateSettings,
  updateSettingsOrThrow,
  hostScope,
  nativeAccounts = false,
  onAccountLocationChange,
  wslSupportedPlatform = false,
  wslAvailable = false,
  wslDistros = EMPTY_WSL_DISTROS,
  wslCapabilitiesLoading = false,
  accountOwnerPlatform = null,
  wslHostDistro = null
}: AccountsPaneProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const searchQuery = useAppStore((s) => s.settingsSearchQuery)
  const codexRateLimits = useAppStore((s) => s.rateLimits.codex)
  const codexRateLimitTarget = useAppStore((s) => s.rateLimits.codexTarget)
  const miniMaxRateLimits = useAppStore((s) => s.rateLimits.minimax)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)
  const fetchSettings = useAppStore((s) => s.fetchSettings)
  const runtimeEnvironments = useAppStore((s) => s.runtimeEnvironments)
  const recordedOpenCodeSettingEditsRef = useRef<Set<'cookie' | 'workspaceId' | 'apiKey'>>(
    new Set()
  )
  const localAccountRuntime = getSelectedAccountRuntime(
    nativeAccounts ? { ...settings, localAccountRuntime: 'host' } : settings,
    wslSupportedPlatform,
    wslAvailable,
    wslDistros,
    wslCapabilitiesLoading,
    wslHostDistro,
    t
  )
  // Route all account actions to the Settings-selected owner, independent of focused host (#7973).
  const accountOwner = hostScope.target
  const isRemoteAccountScope = accountOwner.kind === 'environment'
  const webClient = isWebClientLocation()
  const scopeEnvironmentId = runtimeTargetEnvironmentId(hostScope.target)
  // The settings page keys this pane by owner, even when returning to the same host.
  const accountOwnerKey = getProviderAccountsOwnerKey(accountOwner)
  const mounted = useMountedRef()
  const isCurrentAccountOwner = (): boolean => mounted.current
  // Keep real names separate so scope labels cannot interpolate prose fallbacks.
  const remoteServerName = isRemoteAccountScope
    ? (runtimeEnvironments.find((environment) => environment.id === scopeEnvironmentId)?.name ??
      null)
    : null
  const remoteServerLabel = isRemoteAccountScope
    ? (remoteServerName ??
      t('auto.components.settings.AccountsPane.remoteServerFallback', 'the remote server'))
    : null
  const accountRuntime = isRemoteAccountScope
    ? { runtime: 'host' as const, label: remoteServerLabel ?? '' }
    : localAccountRuntime
  const accountRuntimeSentenceLabel = isRemoteAccountScope
    ? accountRuntime.label
    : getRuntimeSentenceLabel(accountRuntime)
  const localAccountRuntimeSentenceLabel = getRuntimeSentenceLabel(localAccountRuntime)
  // Reassure desktop users that remote scope did not delete local accounts (#8186); web clients cannot switch back to local accounts.
  const remoteAccountScopeNotice =
    isRemoteAccountScope && !webClient ? (
      <ProviderHostScopeControl
        labelPrefix={t('auto.components.settings.AccountsPane.accountScopePrefix', 'Account scope')}
        scope={getRemoteAccountsPaneScope(remoteServerName, t)}
        className="text-xs"
      />
    ) : null

  const {
    ownerCodexAccounts,
    setCodexAccounts,
    codexAccountsLoaded,
    setCodexAccountsLoaded,
    ownerClaudeAccounts,
    setClaudeAccounts,
    ownerUsage,
    rosterOwner,
    accountRosterStatus,
    reload: reloadAccountRoster
  } = useAccountsPaneRoster(scopeEnvironmentId)
  const accountRuntimeUnavailable =
    accountRosterStatus !== 'ready' ||
    (!isRemoteAccountScope && localAccountRuntime.unavailable === true)
  const [codexAction, setCodexAction] = useState<ProviderAccountAction>('idle')
  const [claudeAction, setClaudeAction] = useState<ProviderAccountAction>('idle')
  const claudeSectionShown = matchesSettingsSearch(searchQuery, getAccountsClaudeSearchEntries())
  const codexSectionShown = matchesSettingsSearch(searchQuery, getAccountsCodexSearchEntries())
  const { claudeAccountPlans, codexAccountPlans } = useObservedAccountPlans({
    isRemoteAccountScope,
    ownerUsage:
      scopeEnvironmentId && ownerUsage?.environmentId === scopeEnvironmentId
        ? ownerUsage.rateLimits
        : null,
    claudeShown: claudeSectionShown,
    codexShown: codexSectionShown
  })
  // This desktop's names change with its settings, e.g. a rename in another window.
  const localNames = isRemoteAccountScope ? undefined : settings.managedAccountDisplayNames
  const codexAccounts = useMemo(
    () => withManagedAccountDisplayNames(ownerCodexAccounts, localNames, 'codex'),
    [ownerCodexAccounts, localNames]
  )
  const claudeAccounts = useMemo(
    () => withManagedAccountDisplayNames(ownerClaudeAccounts, localNames, 'claude'),
    [ownerClaudeAccounts, localNames]
  )
  // Capture runtime slots at dialog opening; roster updates could remove the slot needed for restart diffs.
  const [removeCodexTarget, setRemoveCodexTarget] = useState<RemoveAccountTarget | null>(null)
  const [removeClaudeTarget, setRemoveClaudeTarget] = useState<RemoveAccountTarget | null>(null)
  const renameSelection = useAccountRowRenameSelection(
    accountOwnerKey,
    accountRuntime,
    accountRuntimeUnavailable
  )
  const [renamingAccountKeys, setRenamingAccountKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const accountVisibilityOptions = {
    remoteOwner: isRemoteAccountScope,
    ownerPlatform: accountOwnerPlatform
  }
  const visibleClaudeAccounts = claudeAccounts.accounts.filter((account) =>
    providerAccountMatchesView(account, accountRuntime, accountVisibilityOptions)
  )
  const visibleCodexAccounts = codexAccounts.accounts.filter((account) =>
    providerAccountMatchesView(account, accountRuntime, accountVisibilityOptions)
  )
  const activeCodexAccountId = getProviderAccountActiveIdForView(codexAccounts, accountRuntime)
  const activeCodexAccount = codexAccounts.accounts.find(
    (account) => account.id === activeCodexAccountId
  )
  const activeCodexIsApiAccount = activeCodexAccount?.apiAccount === true
  const systemCodexActive = isSystemDefaultActive(
    codexAccounts,
    visibleCodexAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const systemClaudeActive =
    getProviderAccountActiveIdForView(claudeAccounts, accountRuntime) === null
  // System identity reflects the host’s ~/.codex; per-distro WSL uses generic copy.
  const systemCodexIdentity =
    accountRuntime.runtime === 'host' ? codexAccounts.systemDefault : undefined
  // Desktop rate-limit polls cannot describe remote-owned auth warnings.
  const activeCodexAuthWarning = codexAccountsLoaded
    ? activeCodexIsApiAccount
      ? null
      : getCodexAccountAuthWarning({
          limits: isRemoteAccountScope ? null : codexRateLimits,
          target: codexRateLimitTarget,
          runtime: accountRuntime,
          activeAccountId: activeCodexAccountId,
          accountId: activeCodexAccountId,
          authKind: activeCodexAccountId === null ? systemCodexIdentity?.authKind : undefined
        })
    : null
  // An unusable ~/.codex leaves the mirror serving stale settings; surface why edits are ignored.
  const [codexConfigSync, setCodexConfigSync] = useState<CodexConfigSyncStatus | null>(null)
  useEffect(() => {
    // Sync status describes local host homes; WSL/remote scopes mirror unrelated homes.
    if (isRemoteAccountScope || accountRuntime.runtime !== 'host') {
      setCodexConfigSync(null)
      return
    }
    // Retry transient managed-home locks serially; lock release changes no effect dependency and overlapping polls could apply stale results.
    return watchCodexConfigSyncStatus(setCodexConfigSync)
    // Selection changes choose a different mirrored home; refetch rather than describe the previous account.
  }, [isRemoteAccountScope, accountRuntime.runtime, activeCodexAccountId, codexAccountsLoaded])
  const codexConfigSyncWarning = activeCodexIsApiAccount
    ? null
    : getCodexConfigSyncWarning(codexConfigSync)
  const systemCodexMissingSignIn = activeCodexAuthWarning === 'missing-sign-in'
  const systemCodexNeedsSignIn = activeCodexAccountId === null && Boolean(activeCodexAuthWarning)
  const recordOpenCodeSettingEdit = (field: 'cookie' | 'workspaceId' | 'apiKey'): void => {
    if (recordedOpenCodeSettingEditsRef.current.has(field)) {
      return
    }
    recordedOpenCodeSettingEditsRef.current.add(field)
    recordFeatureInteraction('usage-tracking')
  }
  // Usage credentials belong beside the selected host’s poller.
  const usageCredentialHost = { owner: accountOwner, label: remoteServerLabel }
  const usageCredentialHostNamed = Boolean(remoteServerName?.trim())
  const usageHostSettings = useUsageHostSettings(
    accountOwner,
    remoteServerLabel,
    settings,
    updateSettings
  )

  // One construction site: each runner reads the owner ref only when its action settles.
  const { runCodexAccountAction, runClaudeAccountAction, renameAccount } =
    createAccountsPaneRunners({
      settings,
      accountOwner,
      hostLabel: usageCredentialHostNamed ? remoteServerLabel : null,
      isCurrentAccountOwner,
      accountRuntime,
      accountRuntimeUnavailable,
      isRemoteAccountScope,
      codexAccounts,
      setCodexAccounts,
      setCodexAccountsLoaded,
      setCodexAction,
      claudeAccounts,
      setClaudeAccounts,
      setClaudeAction,
      setRenamingAccountKeys,
      fetchSettings,
      recordFeatureInteraction
    })
  const { dialog: apiAccountDialog, sectionModel: apiAccountModel } = useApiAccountEditor({
    target: accountOwner,
    accountRuntime,
    isCurrentTarget: isCurrentAccountOwner,
    claudeAccounts,
    codexAccounts,
    setClaudeAction,
    setCodexAction,
    apiAccountsAvailable: !accountRuntimeUnavailable,
    accountRuntimeUnavailable,
    runClaudeAccountAction,
    runCodexAccountAction
  })
  const model: AccountsPaneSectionModel = {
    settings,
    accountOwner,
    updateSettings,
    updateSettingsOrThrow,
    onAccountLocationChange,
    searchQuery,
    recordFeatureInteraction,
    wslSupportedPlatform,
    wslAvailable,
    wslDistros,
    wslCapabilitiesLoading,
    localAccountRuntime,
    localAccountRuntimeSentenceLabel,
    isRemoteAccountScope,
    accountOrderRosterOwner: rosterOwner,
    accountOrderScopeKey: accountOwnerKey,
    reloadAccountRoster,
    remoteServerName,
    remoteAccountScopeNotice,
    accountRuntime,
    accountRuntimeSentenceLabel,
    accountRuntimeUnavailable,
    ...apiAccountModel,
    accountVisibilityOptions,
    claudeAccounts,
    claudeAction,
    visibleClaudeAccounts,
    systemClaudeActive,
    setRemoveClaudeTarget,
    ...renameSelection,
    renameAccount,
    renamingAccountKeys,
    runClaudeAccountAction,
    codexAccounts,
    codexAction,
    visibleCodexAccounts,
    systemCodexActive,
    systemCodexNeedsSignIn,
    systemCodexMissingSignIn,
    systemCodexIdentity,
    activeCodexAuthWarning,
    activeCodexAccountId,
    codexConfigSync,
    codexConfigSyncWarning,
    codexRateLimits,
    codexRateLimitTarget,
    claudeAccountPlans,
    codexAccountPlans,
    setRemoveCodexTarget,
    runCodexAccountAction,
    recordOpenCodeSettingEdit
  }
  // A desktop reads Grok/Cursor from its own files; the web client gets its server's meter.
  const readsOwnerGrokCursor = !isRemoteAccountScope || webClient
  const managedDataShown = !searchQuery || /opencode|devin|account/i.test(searchQuery)
  const visibleSections = [
    wslSupportedPlatform &&
    !isRemoteAccountScope &&
    !wslHostDistro &&
    matchesSettingsSearch(searchQuery, getAccountsLocationSearchEntries())
      ? renderAccountsLocationSection(model, t)
      : null,
    <AutomaticAccountSwitchingSection key="automatic-switch" model={model} />,
    claudeSectionShown ? renderClaudeAccountsSection(model, t, intlLocale) : null,
    codexSectionShown ? renderCodexAccountsSection(model, t, intlLocale) : null,
    matchesSettingsSearch(searchQuery, getAccountsAntigravitySearchEntries()) ? (
      <AntigravityAccountsSection
        key={`antigravity:${accountOwnerKey}:${accountRuntime.runtime}:${accountRuntime.wslDistro ?? ''}`}
        owner={accountOwner}
        target={{ runtime: accountRuntime.runtime, wslDistro: accountRuntime.wslDistro }}
        label={accountRuntimeSentenceLabel}
        ownerPlatform={accountOwnerPlatform}
      />
    ) : null,
    readsOwnerGrokCursor && matchesSettingsSearch(searchQuery, getAccountsGrokSearchEntries()) ? (
      <GrokAccountsSection key="grok" />
    ) : null,
    managedDataShown ? (
      <ManagedDataAccountsSection
        key={accountOwnerKey}
        provider="opencode"
        target={accountOwner}
        unavailable={accountRosterStatus !== 'ready'}
      />
    ) : null,
    matchesSettingsSearch(searchQuery, getAccountsOpencodeSearchEntries())
      ? renderOpenCodeAccountsSection(model, t)
      : null,
    managedDataShown ? (
      <ManagedDataAccountsSection
        key={`devin:${accountOwnerKey}`}
        provider="devin"
        target={accountOwner}
        unavailable={accountRosterStatus !== 'ready'}
      />
    ) : null,
    matchesSettingsSearch(searchQuery, getAccountsMiniMaxSearchEntries()) ? (
      <MiniMaxAccountsSection
        key={`minimax:${accountOwnerKey}`}
        host={usageCredentialHost}
        usageSettings={usageHostSettings}
        miniMaxRateLimits={isRemoteAccountScope ? null : miniMaxRateLimits}
        recordFeatureInteraction={recordFeatureInteraction}
      />
    ) : null,
    readsOwnerGrokCursor && matchesSettingsSearch(searchQuery, getAccountsCursorSearchEntries()) ? (
      <CursorAccountsSection key="cursor" />
    ) : null,
    matchesSettingsSearch(searchQuery, getAccountsZcodePlanSearchEntries()) ? (
      <ZcodePlanAccountsSection
        key={`zcode:${accountOwnerKey}`}
        host={usageCredentialHost}
        usageSettings={usageHostSettings}
      />
    ) : null
  ]
  return (
    <div className="space-y-8">
      {apiAccountDialog}
      {renderAccountsRemovalDialogs(model, removeCodexTarget, removeClaudeTarget, t)}
      {accountRosterStatus !== 'ready' ? (
        <AccountsPaneRemoteRosterNotice
          status={accountRosterStatus}
          serverLabel={remoteServerLabel}
          onRetry={reloadAccountRoster}
        />
      ) : null}
      <SettingsSectionStack sections={visibleSections} />
    </div>
  )
}
