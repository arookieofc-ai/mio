import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import type { Translate } from '@/i18n/use-translate'
import type { ArchitectureSnapshot } from './architecture-snapshot'

export function snapshotLabel(
  snapshot: Pick<ArchitectureSnapshot, 'provider' | 'created' | 'head'>,
  locale: string,
  t: Translate
) {
  const name =
    snapshot.provider === 'project'
      ? '.mio/architecture.json'
      : snapshot.provider === 'scan'
        ? t('architecture.scan', 'Local scan')
        : formatAgentTypeLabel(snapshot.provider)
  const time = new Date(snapshot.created).toLocaleString(locale, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3
  })
  return [name, time, snapshot.head?.slice(0, 8)].filter(Boolean).join(' · ')
}
