import { useState } from 'react'
import { ArrowRight, Pin, PinOff } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { ArchitectureSource } from '../../../../shared/architecture/project-graph'
import {
  reportBaseline,
  SNAPSHOT_LIMIT,
  type ArchitectureSnapshot,
  type SnapshotHistory
} from './architecture-snapshot'
import { snapshotLabel } from './snapshot-label'
import { SnapshotDifferences } from './SnapshotDifferences'

function SnapshotChoice({
  label,
  value,
  options,
  onChange,
  pinned
}: {
  label: string
  value: ArchitectureSnapshot
  options: ArchitectureSnapshot[]
  onChange: (value: number) => void
  pinned?: number
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <div className="text-2xs font-medium text-muted-foreground">{label}</div>
      <Select value={String(value.created)} onValueChange={(next) => onChange(Number(next))}>
        <SelectTrigger size="sm" className="w-full min-w-0" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-w-[90vw]">
          {options.map((snapshot) => (
            <SelectItem key={snapshot.created} value={String(snapshot.created)}>
              <span className="flex min-w-0 items-center gap-1.5">
                {snapshot.created === pinned && <Pin className="size-3 shrink-0" />}
                <span className="truncate">{snapshotLabel(snapshot, locale, t)}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

type Props = {
  history: SnapshotHistory
  pin: (created?: number) => void
  onOpen: (source: ArchitectureSource) => void
  busy: boolean
  root: string
}

export function SnapshotComparison({ history, pin, onOpen, busy, root }: Props) {
  const { snapshots, pinned } = history
  const t = useTranslate()
  const locale = useIntlLocale()
  const [target, setTarget] = useState<number>()
  const [base, setBase] = useState<number>()
  const latest = snapshots[0]
  const after = snapshots.find((item) => item.created === target) ?? latest
  const older = snapshots.filter((item) => item.created < after.created)
  const before =
    older.find((item) => item.created === base) ??
    older.find((item) => item.created === pinned) ??
    older[0]
  const currentBaseline = reportBaseline(history)
  const awaiting = pinned === latest.created
  return (
    <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto text-xs">
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-4 @3xl/arch:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold">
              {t('architecture.compareTab', 'Compare snapshots')}
            </h2>
            <p className="text-muted-foreground">
              {t(
                'architecture.historyHint',
                'Each successful generation saves a snapshot on this device. Up to {{count}} are kept per workspace.',
                { count: SNAPSHOT_LIMIT }
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pinned !== undefined && (
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => pin()}>
                <PinOff />
                {t('architecture.unpin', 'Unpin baseline')}
              </Button>
            )}
            {!awaiting && (
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => pin(latest.created)}
              >
                <Pin />
                {t('architecture.pinCurrent', 'Pin latest as baseline')}
              </Button>
            )}
          </div>
        </header>
        {awaiting && (
          <p role="status" className="rounded-md border bg-muted/40 px-3 py-2">
            {t(
              'architecture.awaiting',
              'Latest snapshot pinned. Scan again after editing to compare against it in the report.'
            )}
          </p>
        )}
        {!before ? (
          <section className="space-y-3 rounded-lg border bg-card p-5">
            <p className="font-medium">
              {t('architecture.firstSnapshot', 'First snapshot for this workspace')}
            </p>
            <p className="text-muted-foreground">{snapshotLabel(latest, locale, t)}</p>
            <p>
              {t(
                'architecture.captureNext',
                'After you make changes, scan again or reload the project map. You can also run another agent analysis.'
              )}
            </p>
          </section>
        ) : (
          <>
            <div className="flex flex-col gap-3 @3xl/arch:flex-row @3xl/arch:items-end">
              <SnapshotChoice
                label={t('architecture.baseline', 'Baseline')}
                value={before}
                options={older}
                onChange={setBase}
                pinned={pinned}
              />
              <ArrowRight className="mb-2 hidden size-4 text-muted-foreground @3xl/arch:block" />
              <SnapshotChoice
                label={t('architecture.target', 'Compare to')}
                value={after}
                options={snapshots.slice(0, -1)}
                onChange={setTarget}
                pinned={pinned}
              />
              {pinned !== before.created && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => pin(before.created)}
                >
                  <Pin />
                  {t('architecture.pinSelected', 'Use baseline in reports')}
                </Button>
              )}
            </div>
            <div className="space-y-1.5 text-muted-foreground">
              {currentBaseline && (
                <p>
                  {t(
                    'architecture.reportPair',
                    'Reports compare the latest snapshot against {{snapshot}}.',
                    { snapshot: snapshotLabel(currentBaseline, locale, t) }
                  )}
                </p>
              )}
              <p>
                {t(
                  'architecture.compareHint',
                  'Differences cover the entire project. A missing link may reflect scanning or sampling differences.'
                )}
              </p>
              {before.provider !== after.provider && (
                <p className="text-status-warning-text">
                  {t(
                    'architecture.providerChanged',
                    'The snapshots have different sources. Module grouping and coverage may differ.'
                  )}
                </p>
              )}
              {(before.truncated || after.truncated) && (
                <p className="text-status-warning-text">
                  {t(
                    'architecture.truncated',
                    'Coverage is partial. Some files or relationships may be missing.'
                  )}
                </p>
              )}
            </div>
            <SnapshotDifferences
              key={`${before.created}-${after.created}`}
              before={before}
              after={after}
              root={root}
              onOpen={latest === after ? onOpen : undefined}
            />
          </>
        )}
      </div>
    </div>
  )
}
