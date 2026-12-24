import { useState } from 'react'
import { BarChart3, Download, KeyRound, Plus, Users } from 'lucide-react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'
import { renderAccountsLocationSection } from './scope/accounts-pane-location-section'
import { canSignInFromPane } from './scope/accounts-pane-runtime'
import { AutomaticAccountSwitchingSection } from './accounts-pane-automatic-switch-section'
import { MagpieAccountImportSection } from './MagpieAccountImportSection'
import { addClaudeLogin } from './claude/accounts-pane-claude-section'
import { addCodexLogin } from './codex/accounts-pane-codex-section'
import { renderOpenCodeAccountsSection } from './providers/accounts-pane-opencode-section'
import { MiniMaxAccountsSection } from './usage/MiniMaxAccountsSection'
import { ZcodePlanAccountsSection } from './usage/ZcodePlanAccountsSection'
import { ApiServicesSection } from './providers/ApiServicesSection'
import { isNativeCliAccountProvider } from '../../../../../shared/agent-accounts/managed-account-types'
import { NativeCliSignInDialog } from './sign-in/NativeCliSignInDialog'
import { ProfileSignInDialog } from './providers/ProfileSignInDialog'
import { useManagedDataRoster } from './providers/use-managed-data-roster'
import { AccountServicePicker, ServiceDirectory } from './AccountServicePicker'
import { AccountServicePanel } from './AccountServicePanel'
import {
  accountServices,
  apiServices,
  matchingEntries,
  accountView,
  accountServiceForSearch,
  serviceName,
  type DataRoster,
  type AccountTab
} from './account-services'
import type { AccountsPaneProps, AccountsPaneSectionModel } from './accounts-pane-types'
import type { UsageHostSettingsModel } from './usage/use-usage-host-settings'

type AccountsPaneVisibleSectionsInput = {
  accountNavigation?: AccountsPaneProps['accountNavigation']
  model: AccountsPaneSectionModel
  ownerProfiles?: DataRoster
  dataAccountRevision: number
  onMagpieImport: () => void
  intlLocale?: string
  wslHostDistro: string | null
  readsOwnerGrokCursor: boolean
  usageCredentialHost: { owner: RuntimeClientTarget; label: string | null }
  usageHostSettings: UsageHostSettingsModel
  miniMaxRateLimits: AccountsPaneSectionModel['codexRateLimits']
}

type Panel = 'browse' | 'add' | 'import' | 'signIn' | 'newService'

export function AccountsPaneVisibleSections(
  props: AccountsPaneVisibleSectionsInput
): React.JSX.Element {
  const { model, dataAccountRevision, ownerProfiles } = props
  const roster = useManagedDataRoster(
    model.accountOwner,
    model.accountRuntime,
    dataAccountRevision,
    ownerProfiles
  )
  const view = accountView(props.accountNavigation?.sectionId, model.searchQuery)
  return (
    <AccountDirectory
      key={JSON.stringify([
        view.tab,
        view.id,
        props.accountNavigation?.sectionId,
        model.accountOwner,
        model.accountRuntime.runtime,
        model.accountRuntime.wslDistro
      ])}
      {...props}
      roster={roster}
      initialView={view}
    />
  )
}

function AccountDirectory(
  props: AccountsPaneVisibleSectionsInput & {
    roster: ReturnType<typeof useManagedDataRoster>
    initialView: ReturnType<typeof accountView>
  }
): React.JSX.Element {
  const {
    model,
    roster,
    initialView,
    onMagpieImport,
    intlLocale,
    wslHostDistro,
    readsOwnerGrokCursor,
    usageCredentialHost,
    usageHostSettings,
    miniMaxRateLimits
  } = props
  const t = useTranslate()
  const { accountOwner, accountRuntime, isRemoteAccountScope } = model
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const [tab, setTab] = useState<AccountTab>(initialView.tab)
  const [selected, setSelected] = useState(initialView.id)
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [importService, setImportService] = useState<string>()
  const [renewLabel, setRenewLabel] = useState<string>()
  const [renewAccountId, setRenewAccountId] = useState<string>()
  const target = props.accountNavigation
  const services = accountServices(model, roster.data)
  const visibleServices =
    tab === 'login'
      ? services
      : services.filter(
          (service) =>
            apiServices.includes(service.id) && service.entries.some((entry) => entry.tab === 'api')
        )
  const activeService = visibleServices.some((service) => service.id === selected)
    ? selected
    : (visibleServices[0]?.id ?? selected)
  const blocked =
    roster.busy ||
    model.accountRuntimeUnavailable ||
    model.wslCapabilitiesLoading ||
    model.codexAction !== 'idle' ||
    model.claudeAction !== 'idle'
  const filtered = !!query.trim() || pending
  const groups = visibleServices
    .map((service) => ({
      service,
      entries: matchingEntries(service, tab, query, pending)
    }))
    .filter(({ service, entries }) => {
      if (!filtered) {
        return service.id === activeService
      }
      const term = query.trim().toLowerCase()
      return (
        entries.length > 0 ||
        (!pending &&
          (service.id === term ||
            serviceName(service.id).toLowerCase() === term ||
            service.id === accountServiceForSearch(term)))
      )
    })
  function navigate(next: AccountTab, id: string): void {
    setTab(next)
    setSelected(next === 'api' && !apiServices.some((key) => key === id) ? 'opencode' : id)
    setQuery('')
    setPending(false)
    setPanel(null)
  }
  function openImport(id?: string, label?: string): void {
    setImportService(id)
    setRenewLabel(label)
    setPanel('import')
  }
  function add(id: string, accountId?: string): void {
    if (blocked) {
      return
    }
    navigate(tab, id)
    setRenewAccountId(accountId)
    if (tab === 'api') {
      setPanel('newService')
    } else if (id === 'codex' || id === 'claude') {
      if (!canSignInFromPane(model.accountVisibilityOptions)) {
        return
      }
      if (id === 'codex') {
        addCodexLogin(model)
      } else {
        void addClaudeLogin(model)
      }
    } else if (
      id === 'devin' ||
      id === 'opencode' ||
      id === 'gemini' ||
      isNativeCliAccountProvider(id)
    ) {
      setPanel('signIn')
    } else if (id !== 'antigravity') {
      openImport(id)
    }
  }
  const api = tab === 'api'
  const placeholder = api
    ? t('accounts.directory.searchApi', 'Search API configurations')
    : t('accounts.directory.search', 'Search services, accounts or plans')
  return (
    <div className="@container space-y-5">
      <Tabs
        value={tab}
        onValueChange={(value) => navigate(value === 'api' ? 'api' : 'login', selected)}
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="login">
              <Users />
              {t('accounts.loginTitle', 'Login accounts')}
            </TabsTrigger>
            <TabsTrigger value="api">
              <KeyRound />
              {t('accounts.directory.api', 'API management')}
            </TabsTrigger>
          </TabsList>
          {model.wslSupportedPlatform && !isRemoteAccountScope && !wslHostDistro ? (
            renderAccountsLocationSection(model, t)
          ) : (
            <span className="max-w-full truncate text-xs text-muted-foreground">
              {accountRuntime.label}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 flex-1 basis-full items-center gap-2 @lg:basis-64">
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-8 min-w-0 flex-1"
              placeholder={placeholder}
              aria-label={placeholder}
            />
            <Button
              size="sm"
              variant="ghost-muted"
              onClick={() => openSettingsTarget({ pane: 'stats', repoId: null })}
            >
              <BarChart3 />
              {t('auto.components.stats.UsageOverviewPane.c760c481c5', 'Usage Overview')}
            </Button>
          </div>
          <Button size="sm" variant="outline" disabled={blocked} onClick={() => openImport()}>
            <Download />
            {t('accounts.magpieAccounts.title', 'Import from Magpie')}
          </Button>
          <Button size="sm" disabled={blocked} onClick={() => setPanel(api ? 'newService' : 'add')}>
            <Plus />
            {api
              ? t('accounts.apiServices.add', 'Add provider')
              : t('auto.components.settings.AccountsPane.7e9977b560', 'Add account')}
          </Button>
        </div>
        <TabsContent value={tab} className="min-w-0">
          <div className="mt-2 space-y-5">
            {api && (
              <ApiServicesSection
                model={model}
                query={query}
                blocked={blocked}
                revision={props.dataAccountRevision}
                adding={panel === 'newService'}
                onCloseAdd={() => setPanel(null)}
                onApplied={(agent) => {
                  navigate('api', agent)
                  onMagpieImport()
                }}
              />
            )}
            {api && visibleServices.length > 0 && (
              <h3 className="text-base font-semibold leading-tight">
                {t('accounts.apiServices.profiles', 'Agent configurations')}
              </h3>
            )}
            <AccountServicePicker
              services={visibleServices}
              tab={tab}
              selected={activeService}
              onSelect={(id) => navigate(tab, id)}
              onBrowse={() => setPanel('browse')}
              pending={pending}
              onPending={() => setPending((value) => !value)}
            />
            {roster.failed && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
              >
                {t('accounts.directory.dataError', 'Some accounts could not be read on {{host}}.', {
                  host: accountRuntime.label
                })}
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={roster.loading}
                  onClick={() => void roster.reload()}
                >
                  {t('accounts.managedData.refresh', 'Refresh accounts')}
                </Button>
              </div>
            )}
            {!api && groups.length === 0 && (
              <p className="py-5 text-center text-sm text-muted-foreground">
                {t('accounts.directory.empty', 'No matches')}
              </p>
            )}
            {groups.map(({ service, entries }) => (
              <AccountServicePanel
                key={service.id}
                model={model}
                tab={tab}
                service={service}
                entries={entries}
                filtered={filtered}
                roster={roster}
                intlLocale={intlLocale}
                readsOwnerGrokCursor={readsOwnerGrokCursor}
                onAdd={() => add(service.id)}
                onRenew={(id, label, accountId) =>
                  accountId ? add(id, accountId) : openImport(id, label)
                }
                onNavigate={navigate}
              />
            ))}
            {!api && !filtered && <AutomaticAccountSwitchingSection model={model} />}
            {api && !filtered && (
              <SettingsGroup>
                <SettingsGroupDisclosure
                  label={t('accounts.directory.usage', 'Usage credentials')}
                  description={t('accounts.directory.usageServices', 'OpenCode Go · MiniMax · GLM')}
                  forceOpen={
                    !!model.searchQuery ||
                    !!target?.sectionId?.match(/accounts-(minimax|opencode-go|zcode)/)
                  }
                >
                  <div className="space-y-5 pb-4">
                    {!isRemoteAccountScope && renderOpenCodeAccountsSection(model, t)}
                    <MiniMaxAccountsSection
                      host={usageCredentialHost}
                      usageSettings={usageHostSettings}
                      miniMaxRateLimits={isRemoteAccountScope ? null : miniMaxRateLimits}
                      recordFeatureInteraction={model.recordFeatureInteraction}
                    />
                    <ZcodePlanAccountsSection
                      host={usageCredentialHost}
                      usageSettings={usageHostSettings}
                    />
                  </div>
                </SettingsGroupDisclosure>
              </SettingsGroup>
            )}
          </div>
        </TabsContent>
      </Tabs>
      {(panel === 'browse' || panel === 'add') && (
        <ServiceDirectory
          services={visibleServices}
          tab={tab}
          adding={panel === 'add'}
          onSelect={(id) => (panel === 'add' ? add(id) : navigate(tab, id))}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'import' && (
        <MagpieAccountImportSection
          model={model}
          tab={tab}
          service={importService}
          renewLabel={renewLabel}
          onClose={() => setPanel(null)}
          onImported={onMagpieImport}
        />
      )}
      {panel === 'signIn' && isNativeCliAccountProvider(selected) && (
        <NativeCliSignInDialog
          provider={selected}
          accountId={renewAccountId}
          owner={accountOwner}
          runtime={accountRuntime}
          onClose={() => setPanel(null)}
          onSaved={() => {
            setPanel(null)
            void roster.reload()
          }}
        />
      )}
      {panel === 'signIn' &&
        (selected === 'devin' || selected === 'opencode' || selected === 'gemini') && (
          <ProfileSignInDialog
            id={selected}
            accountId={renewAccountId}
            host={accountRuntime.label}
            wsl={accountRuntime.runtime === 'wsl'}
            onClose={() => setPanel(null)}
            onImport={() => openImport(selected === 'opencode' ? undefined : selected)}
            onRefresh={() => {
              setPanel(null)
              void roster.reload()
            }}
          />
        )}
    </div>
  )
}
