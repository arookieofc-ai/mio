import { useTranslate } from '@/i18n/use-translate'
import { formatMemory } from '@/components/status-bar/resources/popover/resource-usage-metrics'
import type { LanguageServiceUsage } from '../../../../../shared/editor/language-service-mode'

export function LanguageServiceUsageList({ services }: { services?: LanguageServiceUsage[] }) {
  const t = useTranslate()
  if (!services?.length) {
    return null
  }
  return (
    <div className="space-y-1 text-xs tabular-nums">
      {services.map(({ name, pid, memoryBytes, startupMs }) => (
        <div key={pid} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="truncate font-medium">{name}</span>
          <span className="text-muted-foreground">
            {t('updates.installBlock.processId', 'PID {{pid}}', { pid })}
          </span>
          {memoryBytes !== null && <span>{formatMemory(memoryBytes)}</span>}
          {startupMs !== null && (
            <span className="text-muted-foreground">
              {t('ideResources.startup', 'Startup {{duration}} ms', { duration: startupMs })}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}
