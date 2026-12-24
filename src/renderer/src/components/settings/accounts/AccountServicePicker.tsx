import { useState } from 'react'
import { ChevronRight, CircleAlert, Plus } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../ui/dialog'
import { Input } from '../../ui/input'
import {
  accountServiceForSearch,
  primaryServices,
  serviceName,
  type AccountService,
  type AccountTab
} from './account-services'

export function ServiceIcon({ id }: { id: string }): React.JSX.Element {
  switch (id) {
    case 'claude':
    case 'codex':
    case 'devin':
    case 'grok':
    case 'copilot':
    case 'opencode':
    case 'cursor':
    case 'antigravity':
    case 'mistral-vibe':
      return <AgentIcon agent={id} size={19} className="shrink-0" />
    default:
      return (
        <span
          aria-hidden="true"
          className="flex size-5 shrink-0 items-center justify-center rounded bg-muted text-xs font-semibold"
        >
          {serviceName(id).slice(0, 1).toUpperCase()}
        </span>
      )
  }
}

function ServiceButton({
  service,
  tab,
  selected,
  onSelect,
  adding = false
}: {
  service: AccountService
  tab: AccountTab
  selected?: boolean
  onSelect: (id: string) => void
  adding?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const count = service.entries.filter((entry) => entry.tab === tab).length
  const current = service.entries.find((entry) => entry.active && entry.tab === tab)
  let label = count
    ? t('accounts.directory.choose', 'Select an account')
    : t('auto.components.settings.AccountsPane.7e9977b560', 'Add account')
  if (tab === 'api') {
    label = count
      ? t('accounts.directory.viewApi', 'View API')
      : t('accounts.directory.apiAdd', 'Add API')
  }
  if (current) {
    label = current.label
  }
  if (adding) {
    if (tab === 'api') {
      label =
        service.id === 'codex'
          ? 'Responses'
          : service.id === 'claude'
            ? 'Messages'
            : t('accounts.directory.compatible', 'OpenAI compatible')
    } else if (['devin', 'opencode', 'gemini'].includes(service.id)) {
      label = t('accounts.directory.terminal', 'Sign in via CLI')
    } else if (['codex', 'claude', 'antigravity', 'copilot', 'grok'].includes(service.id)) {
      label = t('accounts.claude.signIn', 'Sign in')
    } else {
      label = t('accounts.magpieAccounts.title', 'Import from Magpie')
    }
  }
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(service.id)}
      className={cn(
        'flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-card/50 px-2 py-2.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring @sm:gap-2.5 @sm:px-3',
        selected && 'border-foreground/25 bg-accent text-accent-foreground'
      )}
    >
      <ServiceIcon id={service.id} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium" title={serviceName(service.id)}>
          {service.id === 'claude' || service.id === 'copilot' ? (
            <>
              <span className="@sm:hidden">
                {service.id === 'claude'
                  ? t('accounts.directory.claudeShort', 'Claude')
                  : t('accounts.directory.copilotShort', 'Copilot')}
              </span>
              <span className="hidden @sm:inline">{serviceName(service.id)}</span>
            </>
          ) : (
            serviceName(service.id)
          )}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {current && !adding && (
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                current.pending ? 'bg-destructive' : 'bg-status-success'
              )}
            />
          )}
          <span className="truncate" title={label}>
            {label}
          </span>
        </span>
      </span>
      {adding ? (
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
      ) : count ? (
        <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
      ) : (
        <Plus className="size-3.5 shrink-0 text-muted-foreground" />
      )}
    </button>
  )
}

export function AccountServicePicker({
  services,
  tab,
  selected,
  onSelect,
  onBrowse,
  pending,
  onPending
}: {
  services: AccountService[]
  tab: AccountTab
  selected: string
  onSelect: (id: string) => void
  onBrowse: () => void
  pending: boolean
  onPending: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (tab === 'api' && !services.length) {
    return null
  }
  const items = services.flatMap((service) => service.entries.filter((entry) => entry.tab === tab))
  const pendingCount = items.filter((entry) => entry.pending).length
  const keys = primaryServices.includes(selected)
    ? primaryServices
    : [...primaryServices.slice(0, -1), selected]
  const tiles =
    tab === 'api'
      ? services
      : keys.flatMap((id) => services.find((service) => service.id === id) ?? [])
  return (
    <div className="space-y-2">
      {tab === 'login' && (
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {t('accounts.directory.total', '{{total}} accounts', { total: items.length })}
            </span>
            {(pendingCount > 0 || pending) && (
              <Button
                variant={pending ? 'destructive-chip' : 'ghost-destructive'}
                size="xs"
                aria-pressed={pending}
                onClick={onPending}
              >
                <CircleAlert />
                {t('accounts.directory.pending', 'Sign-in needed · {{total}}', {
                  total: pendingCount
                })}
              </Button>
            )}
          </div>
          <Button variant="ghost" size="xs" onClick={onBrowse}>
            {t('accounts.directory.all', 'All services')} · {services.length}
            <ChevronRight />
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 @lg:grid-cols-3">
        {tiles.map((service) => (
          <ServiceButton
            key={service.id}
            tab={tab}
            service={service}
            selected={selected === service.id && !pending}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  )
}

export function ServiceDirectory({
  services,
  tab,
  adding,
  onSelect,
  onClose
}: {
  services: AccountService[]
  tab: AccountTab
  adding: boolean
  onSelect: (id: string) => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matchedId = accountServiceForSearch(term)
  const matches = services.filter(
    (service) =>
      service.id === matchedId ||
      [
        service.id,
        serviceName(service.id),
        ...service.entries.filter((entry) => entry.tab === tab).map((entry) => entry.search)
      ].some((value) => value.toLowerCase().includes(term))
  )
  const groups =
    tab === 'api'
      ? [{ title: '', items: matches }]
      : [
          {
            title: t('accounts.directory.existing', 'With accounts'),
            items: matches.filter((service) => service.entries.some((entry) => entry.tab === tab))
          },
          {
            title: t('accounts.directory.others', 'Other services'),
            items: matches.filter((service) => !service.entries.some((entry) => entry.tab === tab))
          }
        ]
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent size="form" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            {adding
              ? tab === 'api'
                ? t('accounts.directory.apiAdd', 'Add API')
                : t('accounts.directory.signIn', 'Choose a service to sign in')
              : t('accounts.directory.all', 'All services')}
          </DialogTitle>
        </DialogHeader>
        {tab === 'login' && (
          <Input
            type="search"
            aria-label={t('accounts.directory.find', 'Search services or accounts')}
            placeholder={t('accounts.directory.find', 'Search services or accounts')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
        <div className="@container max-h-[55vh] space-y-4 scrollbar-sleek overflow-y-auto p-0.5">
          {groups.map(
            ({ title, items }) =>
              items.length > 0 && (
                <div key={title} className="space-y-2">
                  {title && <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>}
                  <div className="grid gap-2 @sm:grid-cols-2">
                    {items.map((service) => (
                      <ServiceButton
                        key={service.id}
                        service={service}
                        tab={tab}
                        adding={adding}
                        onSelect={onSelect}
                      />
                    ))}
                  </div>
                </div>
              )
          )}
          {!matches.length && (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {t('accounts.directory.empty', 'No matches')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
