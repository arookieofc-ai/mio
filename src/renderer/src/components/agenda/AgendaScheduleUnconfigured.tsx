import { Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function AgendaScheduleUnconfigured({
  t,
  hasEvents,
  onConnect
}: {
  t: Translate
  hasEvents: boolean
  onConnect: () => void
}): React.JSX.Element {
  return (
    <div className={cn('rounded-lg border border-border bg-background p-3.5', hasEvents && 'mt-4')}>
      <p className="text-[13px] font-medium text-foreground">
        {t('agenda.schedule.notConnectedTitle', 'Google Calendar not connected')}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {t(
          'agenda.schedule.notConnectedBody',
          'Connect a Google account in Mio Settings to also include your meetings alongside milestone deadlines.'
        )}
      </p>
      <Button type="button" variant="outline" size="xs" className="mt-3" onClick={onConnect}>
        <Settings className="size-3.5" />
        {t('agenda.schedule.connectGoogle', 'Open Google Settings')}
      </Button>
    </div>
  )
}
