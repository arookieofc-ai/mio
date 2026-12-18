import { AlertTriangle, Loader2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'

export function AccountsPaneRemoteRosterNotice({
  status,
  serverLabel,
  onRetry
}: {
  status: 'loading' | 'unavailable'
  serverLabel: string | null
  onRetry: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (status === 'loading') {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-md border border-border/70 px-3 py-2 text-xs text-muted-foreground"
      >
        <Loader2 className="size-3.5 animate-spin" />
        <span>{t('accounts.antigravity.loading', 'Loading accounts…')}</span>
      </div>
    )
  }
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
    >
      <div className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        <div className="min-w-0 space-y-1">
          <p className="font-medium">
            {t(
              'auto.store.slices.runtime.status.runtimeHostUnreachableNamed',
              "Can't reach {{hostName}}",
              {
                hostName:
                  serverLabel ??
                  t(
                    'auto.components.settings.AccountsPane.remoteServerFallback',
                    'the remote server'
                  )
              }
            )}
          </p>
          <p>
            {t(
              'auto.components.settings.AccountsPane.loadAccountsFailed',
              'Could not load provider accounts.'
            )}
          </p>
        </div>
      </div>
      <Button type="button" variant="outline" size="xs" className="shrink-0" onClick={onRetry}>
        {t('auto.components.settings.TasksPane.retryConnection', 'Try again')}
      </Button>
    </div>
  )
}
