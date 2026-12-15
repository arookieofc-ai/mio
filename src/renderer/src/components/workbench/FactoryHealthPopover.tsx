import { useCallback, useState } from 'react'
import { Activity, BookMarked, Check, CheckCircle2, RefreshCw } from 'lucide-react'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import type {
  FactoryReflectProposal,
  FactoryReflectReport
} from '../../../../shared/automations/factory-reflect'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

type AsyncResult<T> = { ok: true; value: T } | { ok: false; error: string }

async function settleAsync<T>(work: () => Promise<T>): Promise<AsyncResult<T>> {
  try {
    return { ok: true, value: await work() }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

async function fetchFactoryReflectReport(
  rootPath: string,
  host: ExecutionHostId
): Promise<FactoryReflectReport | null> {
  const target = ipcOrRuntimeTargetForHostId(host)
  if (!target) {
    return null
  }
  return callRuntimeRpc<FactoryReflectReport>(target, 'pipeline.factory.reflect', {
    workdir: rootPath
  })
}

async function adoptProposalAsIntent(
  rootPath: string,
  host: ExecutionHostId,
  proposal: FactoryReflectProposal
): Promise<boolean> {
  if (!proposal.suggestedDecision || !proposal.suggestedWhy) {
    return false
  }
  const target = ipcOrRuntimeTargetForHostId(host)
  if (!target) {
    return false
  }
  await callRuntimeRpc(target, 'pipeline.intent.add', {
    workdir: rootPath,
    decision: proposal.suggestedDecision,
    why: proposal.suggestedWhy,
    paths: proposal.paths ?? []
  })
  return true
}

function formatRate(value: number | null, fallback: string): string {
  return value === null ? fallback : `${value}%`
}

export function FactoryHealthPopover({
  rootPath,
  host,
  connectionId
}: {
  rootPath: string | null
  host: ExecutionHostId
  connectionId?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [report, setReport] = useState<FactoryReflectReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [adoptedIds, setAdoptedIds] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!rootPath || connectionId) {
      return
    }
    setLoading(true)
    setError(null)
    const result = await settleAsync(() => fetchFactoryReflectReport(rootPath, host))
    setLoading(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setReport(result.value)
  }, [connectionId, host, rootPath])

  if (!rootPath || connectionId) {
    return null
  }

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (nextOpen) {
      void refresh()
    }
  }

  const handleAdopt = async (proposal: FactoryReflectProposal) => {
    if (savingId) {
      return
    }
    setSavingId(proposal.id)
    setError(null)
    const result = await settleAsync(() => adoptProposalAsIntent(rootPath, host, proposal))
    setSavingId(null)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (result.value) {
      setAdoptedIds((prev) => (prev.includes(proposal.id) ? prev : [...prev, proposal.id]))
    }
  }

  const naLabel = t('auto.components.workbench.factory.notAvailable', '—')

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="outline">
          <Activity className="size-3.5 text-primary" />
          <span>{t('auto.components.workbench.factory.triggerLabel', 'Reflect')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96">
        <div className="flex flex-col gap-3 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">
                {t('auto.components.workbench.factory.title', 'Factory Health & Reflect')}
              </span>
              <span className="text-2xs text-muted-foreground">
                {t(
                  'auto.components.workbench.factory.subtitle',
                  'Verification quality metrics and evidence-backed improvement proposals.'
                )}
              </span>
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              disabled={loading}
              aria-label={t('auto.components.workbench.factory.refresh', 'Refresh reflection')}
              onClick={() => void refresh()}
            >
              <RefreshCw className="size-3.5" />
            </Button>
          </div>

          {error ? (
            <p role="alert" className="break-words text-2xs text-destructive">
              {error}
            </p>
          ) : null}

          {loading && !report ? (
            <p className="py-2 text-2xs text-muted-foreground">
              {t('auto.components.workbench.factory.loading', 'Analyzing recent workflow runs...')}
            </p>
          ) : report ? (
            <>
              <div className="grid grid-cols-2 gap-1.5 border-t border-border/60 pt-2">
                <div className="rounded-md border border-border/50 bg-muted/25 px-2.5 py-1.5">
                  <div className="text-3xs text-muted-foreground">
                    {t('auto.components.workbench.factory.firstPassRate', 'First-pass check')}
                  </div>
                  <div className="font-mono text-sm font-semibold text-foreground tabular-nums">
                    {formatRate(report.metrics.firstPassRate, naLabel)}
                  </div>
                </div>
                <div className="rounded-md border border-border/50 bg-muted/25 px-2.5 py-1.5">
                  <div className="text-3xs text-muted-foreground">
                    {t('auto.components.workbench.factory.reviewPassRate', 'Review pass rate')}
                  </div>
                  <div className="font-mono text-sm font-semibold text-foreground tabular-nums">
                    {formatRate(report.metrics.reviewPassRate, naLabel)}
                  </div>
                </div>
                <div className="rounded-md border border-border/50 bg-muted/25 px-2.5 py-1.5">
                  <div className="text-3xs text-muted-foreground">
                    {t('auto.components.workbench.factory.avgRepairRounds', 'Avg repair rounds')}
                  </div>
                  <div className="font-mono text-sm font-semibold text-foreground tabular-nums">
                    {report.metrics.avgRepairRounds}
                  </div>
                </div>
                <div className="rounded-md border border-border/50 bg-muted/25 px-2.5 py-1.5">
                  <div className="text-3xs text-muted-foreground">
                    {t('auto.components.workbench.factory.runsAndHolds', 'Runs / holds')}
                  </div>
                  <div className="font-mono text-sm font-semibold text-foreground tabular-nums">
                    {t('auto.components.workbench.factory.runsHoldsValue', '{{runs}} / {{holds}}', {
                      runs: report.metrics.totalRuns,
                      holds: report.metrics.alignmentHolds
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-border/60 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-2xs font-medium text-muted-foreground">
                    {t('auto.components.workbench.factory.reflectHeading', 'Reflect verdict')}
                  </span>
                  <Badge variant={report.verdict === 'no-change' ? 'outline' : 'warning'}>
                    {report.verdict === 'no-change'
                      ? t('auto.components.workbench.factory.verdictNoChange', 'No change needed')
                      : t(
                          'auto.components.workbench.factory.verdictPropose',
                          '{{count}} proposal(s)',
                          { count: report.proposals.length }
                        )}
                  </Badge>
                </div>

                {report.verdict === 'no-change' ? (
                  <div className="flex items-start gap-2 rounded-md border border-border/50 bg-muted/20 px-2.5 py-2 text-2xs text-muted-foreground">
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-status-success" />
                    <span>
                      {report.metrics.totalRuns === 0
                        ? t(
                            'auto.components.workbench.factory.noRunsYet',
                            'No workflow runs recorded for this workspace yet. Complete a run to build baseline metrics.'
                          )
                        : t(
                            'auto.components.workbench.factory.healthyNoChange',
                            'Recent runs look healthy with no recurring failure patterns. Keeping current rules unchanged.'
                          )}
                    </span>
                  </div>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {report.proposals.map((proposal) => {
                      const adopted = adoptedIds.includes(proposal.id)
                      const canAdopt = Boolean(proposal.suggestedDecision && proposal.suggestedWhy)
                      return (
                        <li
                          key={proposal.id}
                          className="flex flex-col gap-1 rounded-md border border-border/50 bg-muted/25 px-2.5 py-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-medium text-foreground">{proposal.title}</span>
                            {adopted ? (
                              <Badge variant="outline">
                                <Check className="size-3" />
                                {t('auto.components.workbench.factory.adopted', 'Saved')}
                              </Badge>
                            ) : canAdopt ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                disabled={savingId !== null}
                                onClick={() => void handleAdopt(proposal)}
                              >
                                <BookMarked className="size-3" />
                                {t(
                                  'auto.components.workbench.factory.adoptToIntent',
                                  'Save Intent'
                                )}
                              </Button>
                            ) : null}
                          </div>
                          <p className="text-2xs text-muted-foreground">{proposal.rationale}</p>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
