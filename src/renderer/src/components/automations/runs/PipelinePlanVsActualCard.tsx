import { GitCompareArrows } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatUiNarrowDuration } from '@/i18n/relative-time-format'
import { cn } from '@/lib/class-names'
import type { PipelineExecution } from '../../../../../shared/automations/automation-pipeline'
import type { RunTask } from './PipelineRunTrace'
import { comparePipelineBaseline } from './pipeline-baseline-comparison-model'

export type PipelineBaselineState = 'none' | 'loading' | 'unavailable' | 'ready'

const NOTICE_CLASS = 'border-t border-border/50 px-3 py-4 text-xs text-muted-foreground'

/**
 * Compares the current run's recorded stage durations with an earlier completed run's recorded
 * durations. It never estimates a stage or a total for time that was not observed.
 */
export function PipelinePlanVsActualCard({
  current,
  currentTasks,
  baseline,
  baselineLabel,
  state
}: {
  current: PipelineExecution
  currentTasks: readonly RunTask[]
  baseline?: { pipeline: PipelineExecution; tasks: readonly RunTask[] }
  baselineLabel?: string
  state: PipelineBaselineState
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const comparison =
    state === 'ready' && baseline
      ? comparePipelineBaseline({ current, currentTasks, previous: baseline })
      : undefined
  const title = t('automations.pipeline.baseline.title', 'Run vs previous')
  const duration = (milliseconds: number) =>
    formatUiNarrowDuration(Math.max(0, Math.abs(milliseconds)) / 1000, 'second', locale)
  return (
    <section
      aria-label={title}
      className="min-w-0 overflow-hidden rounded-lg border border-border bg-card/50"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <GitCompareArrows aria-hidden="true" className="size-4 text-muted-foreground" />
          <h4 className="text-sm font-medium">{title}</h4>
        </div>
        {baselineLabel && state !== 'none' && (
          <p className="min-w-0 break-words text-xs text-muted-foreground">
            {t('automations.pipeline.baseline.against', 'Compared with {{run}}', {
              run: baselineLabel
            })}
          </p>
        )}
      </header>
      {state === 'none' ? (
        <p className={NOTICE_CLASS}>
          {t(
            'automations.pipeline.baseline.none',
            'No earlier completed run of this automation has recorded stage timings.'
          )}
        </p>
      ) : state === 'loading' ? (
        <p role="status" className={NOTICE_CLASS}>
          {t('automations.pipeline.baseline.loading', 'Reading the earlier run’s stage timings…')}
        </p>
      ) : state === 'unavailable' || !comparison ? (
        <p className={NOTICE_CLASS}>
          {state === 'unavailable'
            ? t(
                'automations.pipeline.baseline.unavailable',
                'The earlier run’s stage timings are unavailable.'
              )
            : t(
                'automations.pipeline.baseline.noShared',
                'The two runs share no completed stage timings.'
              )}
        </p>
      ) : (
        <div className="border-t border-border/50">
          <p className="px-3 py-2 text-xs text-muted-foreground">
            {t('automations.pipeline.baseline.stages', '{{count}} shared stages', {
              count: comparison.stages.length
            })}
          </p>
          <ul className="divide-y divide-border/50 border-t border-border/50">
            {comparison.stages.map((stage) => {
              const slower = stage.deltaMs > 0
              const faster = stage.deltaMs < 0
              return (
                <li
                  key={stage.nodeId}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-1.5 text-xs"
                >
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="break-words font-medium">{stage.nodeName}</span>
                    {stage.currentRounds !== undefined && stage.currentRounds > 1 && (
                      <span className="text-muted-foreground tabular-nums">
                        {t('automations.pipeline.baseline.rounds', '{{count}} rounds', {
                          count: stage.currentRounds
                        })}
                      </span>
                    )}
                  </span>
                  <span className="flex flex-wrap items-baseline gap-x-2 font-mono tabular-nums">
                    <span className="text-muted-foreground">{duration(stage.previousMs)}</span>
                    <span aria-hidden="true" className="text-muted-foreground">
                      →
                    </span>
                    <span>{duration(stage.currentMs)}</span>
                    <span
                      className={cn(
                        'w-16 text-right',
                        slower
                          ? 'text-status-warning-text'
                          : faster
                            ? 'text-status-success'
                            : 'text-muted-foreground'
                      )}
                    >
                      {stage.deltaMs === 0
                        ? t('automations.pipeline.baseline.same', 'same')
                        : `${slower ? '+' : '−'}${duration(stage.deltaMs)}`}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
          {(comparison.onlyCurrent.length > 0 || comparison.onlyPrevious.length > 0) && (
            <p className="border-t border-border/50 px-3 py-2 text-xs text-muted-foreground">
              {t(
                'automations.pipeline.baseline.excluded',
                'Stages only one run recorded are kept out of this comparison.'
              )}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
