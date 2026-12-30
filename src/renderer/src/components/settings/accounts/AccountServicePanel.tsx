import {
  isApiProfile,
  isNativeCliAccountProvider
} from '../../../../../shared/agent-accounts/managed-account-types'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import { renderClaudeAccountsSection } from './claude/accounts-pane-claude-section'
import { renderCodexAccountsSection } from './codex/accounts-pane-codex-section'
import { AntigravityAccountsSection } from './providers/AntigravityAccountsSection'
import { GrokAccountsSection } from './providers/GrokAccountsSection'
import { ManagedDataAccountsSection } from './providers/ManagedDataAccountsSection'
import { CursorAccountsSection } from './providers/CursorAccountsSection'
import { ApiAccountList } from './providers/ApiAccountList'
import type { useManagedDataRoster } from './providers/use-managed-data-roster'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import {
  profileService,
  type AccountService,
  type AccountTab,
  type ServiceEntry,
  serviceName
} from './account-services'

export function AccountServicePanel({
  model,
  tab,
  service,
  entries,
  filtered,
  roster,
  intlLocale,
  readsOwnerGrokCursor,
  onAdd,
  onRenew,
  onNavigate
}: {
  model: AccountsPaneSectionModel
  tab: AccountTab
  service: AccountService
  entries: ServiceEntry[]
  filtered: boolean
  roster: ReturnType<typeof useManagedDataRoster>
  intlLocale?: string
  readsOwnerGrokCursor: boolean
  onAdd: () => void
  onRenew: (id: string, label: string, accountId?: string) => void
  onNavigate: (tab: AccountTab, id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { id } = service
  const native = id === 'codex' || id === 'claude'
  const provider =
    id === 'devin' || id === 'gemini' || isNativeCliAccountProvider(id) ? id : 'opencode'
  const source = roster.data[provider]
  const active = source?.accounts.find((account) => account.id === source.activeAccountId)
  const activeService = active && provider === 'opencode' ? profileService(active) : provider
  const other = service.entries.find((entry) => entry.active && entry.tab !== tab)
  const current =
    !native && active && activeService !== id
      ? {
          label: active.label,
          tab: isApiProfile(active) ? ('api' as const) : ('login' as const),
          id: activeService
        }
      : other
        ? { label: other.label, tab: other.tab, id }
        : null
  const state = source && {
    ...source,
    accounts: source.accounts.filter((account) => entries.some((entry) => entry.id === account.id))
  }
  let accounts: React.ReactNode
  if (native) {
    accounts =
      tab === 'api' ? (
        <ApiAccountList provider={id} model={model} entries={entries} intlLocale={intlLocale} />
      ) : id === 'codex' ? (
        renderCodexAccountsSection(model, entries, filtered, t, intlLocale)
      ) : (
        renderClaudeAccountsSection(model, entries, filtered, t, intlLocale)
      )
  } else if (id !== 'antigravity' || entries.length > 0) {
    accounts = (
      <ManagedDataAccountsSection
        provider={provider}
        target={model.accountOwner}
        runtime={model.accountRuntime}
        state={state}
        serviceId={id}
        api={tab === 'api'}
        unavailable={model.accountRuntimeUnavailable}
        loading={roster.loading}
        busy={roster.busy}
        setBusy={roster.setBusy}
        onRefresh={() => void roster.reload()}
        onAdd={onAdd}
        onRenew={onRenew}
        onUpdated={(next) => roster.update(provider, next)}
      />
    )
  }
  return (
    <div className="min-w-0 space-y-5">
      {current && (
        <div className="flex flex-wrap items-center justify-between gap-1 rounded-md bg-muted/60 px-3 py-1.5 text-xs">
          <span className="min-w-0 truncate">
            {t('accounts.directory.using', '{{agent}} is using {{source}}', {
              agent: native ? serviceName(id) : serviceName(provider),
              source:
                current.tab === 'api'
                  ? `API · ${current.label}`
                  : native
                    ? current.label
                    : `${serviceName(current.id)} · ${current.label}`
            })}
          </span>
          <Button variant="ghost" size="xs" onClick={() => onNavigate(current.tab, current.id)}>
            {current.tab === 'api'
              ? t('accounts.directory.viewApi', 'View API')
              : t('accounts.directory.viewLogin', 'View login')}
          </Button>
        </div>
      )}
      {accounts}
      {!filtered && id === 'antigravity' && (
        <AntigravityAccountsSection
          owner={model.accountOwner}
          target={{
            runtime: model.accountRuntime.runtime,
            wslDistro: model.accountRuntime.wslDistro
          }}
          label={model.accountRuntimeSentenceLabel}
          ownerPlatform={model.accountVisibilityOptions.ownerPlatform}
        />
      )}
      {tab === 'login' && !filtered && readsOwnerGrokCursor && id === 'grok' && (
        <GrokAccountsSection key={source?.activeAccountId ?? 'system'} />
      )}
      {!filtered && readsOwnerGrokCursor && id === 'cursor' && <CursorAccountsSection />}
    </div>
  )
}
