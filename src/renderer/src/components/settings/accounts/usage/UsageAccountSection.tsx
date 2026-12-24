import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEventHandler,
  type ReactNode
} from 'react'
import { ExternalLink, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/class-names'
import type { CursorAccountStatus } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { Button } from '../../../ui/button'
import { SettingsGroup } from '../../section-layout/SettingsGroup'

export function UsageAccountSection({
  id,
  icon,
  title,
  description,
  link,
  children
}: {
  id: string
  icon: ReactNode
  title: string
  description: string
  link?: { href: string; label: string; onClick?: MouseEventHandler<HTMLAnchorElement> }
  children: ReactNode
}): React.JSX.Element {
  return (
    <div id={id} className="scroll-mt-6">
      <SettingsGroup
        title={
          <span className="flex items-center gap-2">
            {icon}
            {title}
          </span>
        }
        description={description}
        action={
          link ? (
            <a
              href={link.href}
              target="_blank"
              onClick={link.onClick}
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {link.label}
              <ExternalLink className="size-3" />
            </a>
          ) : null
        }
      >
        {children}
      </SettingsGroup>
    </div>
  )
}

export function UsageAccountStatusRow({
  active,
  className,
  action,
  children
}: {
  active: boolean
  className: string
  action?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-start gap-3 py-3">
      <ShieldCheck
        className={cn(
          'mt-0.5 size-4 shrink-0',
          active ? 'text-foreground' : 'text-muted-foreground'
        )}
      />
      <div className={className}>{children}</div>
      {action}
    </div>
  )
}

async function refreshUsage(refresh: () => Promise<void>, setRefreshing: (value: boolean) => void) {
  setRefreshing(true)
  try {
    await refresh()
  } finally {
    setRefreshing(false)
  }
}

export function useUsageAccountRefresh(refresh: () => Promise<void>) {
  const [refreshing, setRefreshing] = useState(false)
  return { refreshing, onRefresh: () => refreshUsage(refresh, setRefreshing) }
}

type LocalUsageAccountStatus = Pick<
  CursorAccountStatus,
  'signedIn' | 'email' | 'tokenFresh' | 'error'
> &
  Partial<Pick<CursorAccountStatus, 'displayName' | 'credentialSource'>>

export function useLocalUsageAccountStatus(provider: 'cursor' | 'grok', updatedAt?: number) {
  const [status, setStatus] = useState<LocalUsageAccountStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const latestLoad = useRef(0)
  const loadStatus = useCallback(async () => {
    const generation = ++latestLoad.current
    let next: LocalUsageAccountStatus
    try {
      next = await window.api[`${provider}Accounts`].getStatus()
    } catch (error) {
      const name = provider === 'cursor' ? 'Cursor' : 'Grok'
      console.error(`Failed to load ${name} account status:`, error)
      next = {
        signedIn: false,
        email: null,
        tokenFresh: false,
        error: error instanceof Error ? error.message : `Unable to read ${name} sign-in`
      }
    }
    if (latestLoad.current === generation) {
      setStatus(next)
      setLoading(false)
    }
  }, [provider])
  useEffect(() => {
    void loadStatus()
  }, [loadStatus, updatedAt])
  return { status, loading, loadStatus }
}

export function UsageAccountRefreshButton({
  label,
  className = 'shrink-0',
  refreshing,
  onRefresh
}: ReturnType<typeof useUsageAccountRefresh> & {
  label: string
  className?: string
}): React.JSX.Element {
  return (
    <Button
      variant="outline"
      size="xs"
      disabled={refreshing}
      onClick={() => void onRefresh()}
      className={className}
    >
      {refreshing ? (
        <Loader2 className="size-3 motion-safe:animate-spin" />
      ) : (
        <RefreshCw className="size-3" />
      )}
      {label}
    </Button>
  )
}
