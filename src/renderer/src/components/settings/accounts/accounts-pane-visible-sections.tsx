import type { ReactElement } from 'react'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { Translate } from '@/i18n/use-translate'
import type { LocalAccountRuntime } from '../../../lib/provider-accounts/account-runtime-label'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import type { UsageHostSettingsModel } from './usage/use-usage-host-settings'
import { matchesSettingsSearch } from '../search/settings-search'
import { getAccountsClaudeSearchEntries } from './accounts-claude-search'
import { getMagpieSearchEntries } from './accounts-magpie-search'
import {
  getAccountsAntigravitySearchEntries,
  getAccountsCodexSearchEntries,
  getAccountsCursorSearchEntries,
  getAccountsGrokSearchEntries,
  getAccountsLocationSearchEntries,
  getAccountsMiniMaxSearchEntries,
  getAccountsOpencodeSearchEntries,
  getAccountsZcodePlanSearchEntries
} from './accounts-search'
import { renderAccountsLocationSection } from './scope/accounts-pane-location-section'
import { AutomaticAccountSwitchingSection } from './accounts-pane-automatic-switch-section'
import { MagpieAccountImportSection } from './MagpieAccountImportSection'
import { renderClaudeAccountsSection } from './claude/accounts-pane-claude-section'
import { renderCodexAccountsSection } from './codex/accounts-pane-codex-section'
import { AntigravityAccountsSection } from './providers/AntigravityAccountsSection'
import { GrokAccountsSection } from './providers/GrokAccountsSection'
import { ManagedDataAccountsSection } from './providers/ManagedDataAccountsSection'
import { renderOpenCodeAccountsSection } from './providers/accounts-pane-opencode-section'
import { CursorAccountsSection } from './providers/CursorAccountsSection'
import { MiniMaxAccountsSection } from './usage/MiniMaxAccountsSection'
import { ZcodePlanAccountsSection } from './usage/ZcodePlanAccountsSection'

type AccountsPaneVisibleSectionsInput = {
  model: AccountsPaneSectionModel
  dataAccountRevision: number
  onMagpieImport: () => void
  t: Translate
  intlLocale?: string
  searchQuery: string
  wslSupportedPlatform: boolean
  isRemoteAccountScope: boolean
  wslHostDistro: string | null
  accountOwnerKey: string
  accountRuntime: LocalAccountRuntime
  accountRuntimeSentenceLabel: string
  accountOwnerPlatform: NodeJS.Platform | null
  readsOwnerGrokCursor: boolean
  managedDataShown: boolean
  usageCredentialHost: { owner: RuntimeClientTarget; label: string | null }
  usageHostSettings: UsageHostSettingsModel
  miniMaxRateLimits: AccountsPaneSectionModel['codexRateLimits']
  recordFeatureInteraction: AccountsPaneSectionModel['recordFeatureInteraction']
}

export function renderAccountsPaneVisibleSections({
  model,
  dataAccountRevision,
  onMagpieImport,
  t,
  intlLocale,
  searchQuery,
  wslSupportedPlatform,
  isRemoteAccountScope,
  wslHostDistro,
  accountOwnerKey,
  accountRuntime,
  accountRuntimeSentenceLabel,
  accountOwnerPlatform,
  readsOwnerGrokCursor,
  managedDataShown,
  usageCredentialHost,
  usageHostSettings,
  miniMaxRateLimits,
  recordFeatureInteraction
}: AccountsPaneVisibleSectionsInput): readonly (ReactElement | null)[] {
  const runtimeKey = `${accountOwnerKey}:${accountRuntime.runtime}:${accountRuntime.wslDistro ?? ''}`
  return [
    wslSupportedPlatform &&
    !isRemoteAccountScope &&
    !wslHostDistro &&
    matchesSettingsSearch(searchQuery, getAccountsLocationSearchEntries())
      ? renderAccountsLocationSection(model, t)
      : null,
    <AutomaticAccountSwitchingSection key="automatic-switch" model={model} />,
    matchesSettingsSearch(searchQuery, getMagpieSearchEntries()) ? (
      <MagpieAccountImportSection
        key={`magpie:${runtimeKey}`}
        model={model}
        onImported={onMagpieImport}
      />
    ) : null,
    matchesSettingsSearch(searchQuery, getAccountsClaudeSearchEntries())
      ? renderClaudeAccountsSection(model, t, intlLocale)
      : null,
    matchesSettingsSearch(searchQuery, getAccountsCodexSearchEntries())
      ? renderCodexAccountsSection(model, t, intlLocale)
      : null,
    matchesSettingsSearch(searchQuery, getAccountsAntigravitySearchEntries()) ? (
      <AntigravityAccountsSection
        key={`antigravity:${accountOwnerKey}:${accountRuntime.runtime}:${accountRuntime.wslDistro ?? ''}`}
        owner={model.accountOwner}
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
        key={`opencode:${runtimeKey}`}
        runtime={accountRuntime}
        revision={dataAccountRevision}
        provider="opencode"
        target={model.accountOwner}
        unavailable={model.accountRuntimeUnavailable}
      />
    ) : null,
    matchesSettingsSearch(searchQuery, getAccountsOpencodeSearchEntries())
      ? renderOpenCodeAccountsSection(model, t)
      : null,
    managedDataShown ? (
      <ManagedDataAccountsSection
        key={`devin:${runtimeKey}`}
        runtime={accountRuntime}
        revision={dataAccountRevision}
        provider="devin"
        target={model.accountOwner}
        unavailable={model.accountRuntimeUnavailable}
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
}
