import {
  CheckCircle2,
  FileCode2,
  GitCommitHorizontal,
  MessageCircleQuestion,
  ShieldCheck,
  TriangleAlert,
  XCircle
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
import type { PipelineExecution } from '../../../../../shared/automations/automation-pipeline'
import { didAutomationPrecheckPass } from '../../../../../shared/automations/launch/automation-precheck'
import {
  classifyChangedPathsRisk,
  isProtectedChangePath,
  orderWalkthroughPaths
} from '../../../../../shared/automations/change-risk-classification'

const MAX_WALKTHROUGH_FILES = 16

function splitCommitSubjectAndWhy(message?: string): { subject: string; why: string } | null {
  if (!message?.trim()) {
    return null
  }
  const lines = message.trim().split(/\r?\n/)
  const subject = lines[0]?.trim() ?? ''
  const why = lines.slice(1).join('\n').trim()
  return subject ? { subject, why } : null
}

export function PipelineEvidenceWalkthrough({
  state,
  objective
}: {
  state: PipelineExecution
  objective?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const nodeNameById = new Map(state.graph.nodes.map((node) => [node.id, node.name ?? node.id]))
  const gateVisits = state.visits.filter((visit) => visit.test)
  const commitVisit = state.visits.findLast((visit) => visit.test?.commitSha)
  const resolvedHolds = state.visits.flatMap((visit) =>
    visit.resolvedHold ? [{ taskId: visit.taskId, ...visit.resolvedHold }] : []
  )

  if (gateVisits.length === 0 && resolvedHolds.length === 0) {
    return null
  }

  const commitTest = commitVisit?.test
  const reviewSummary = state.visits.findLast((visit) => visit.test?.reviewSummary)?.test
    ?.reviewSummary
  const commitParts = splitCommitSubjectAndWhy(commitTest?.commitMessage)
  const changedPaths = commitTest?.commitPaths ?? []
  const orderedPaths = orderWalkthroughPaths(changedPaths)
  const risk =
    commitTest?.commitRisk ??
    (orderedPaths.length > 0 ? classifyChangedPathsRisk(orderedPaths) : undefined)
  const isHighRisk = risk?.level === 'L2' || risk?.level === 'unclassified'
  const labelClass = 'text-2xs font-semibold uppercase tracking-wider text-muted-foreground'

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldCheck aria-hidden="true" className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">
            {t('automations.evidence.heading', 'Change evidence & walkthrough')}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {risk ? (
            <Badge variant={isHighRisk ? 'warning' : 'outline'}>
              {isHighRisk ? <TriangleAlert aria-hidden="true" className="size-3" /> : null}
              {risk.level === 'L0'
                ? t('automations.evidence.riskL0', 'L0 · Docs only')
                : risk.level === 'L1'
                  ? t('automations.evidence.riskL1', 'L1 · Standard review')
                  : risk.level === 'L2'
                    ? t('automations.evidence.riskL2', 'L2 · High-stakes review')
                    : t('automations.evidence.riskUnknown', 'Unclassified risk')}
            </Badge>
          ) : null}
          {commitTest?.commitSha ? (
            <Badge variant="outline">
              <GitCommitHorizontal aria-hidden="true" className="size-3" />
              <code className="font-mono">{commitTest.commitSha.slice(0, 8)}</code>
            </Badge>
          ) : null}
        </div>
      </header>

      <div className="grid min-w-0 gap-4 px-4 py-3.5 text-xs">
        {objective || commitParts || resolvedHolds.length > 0 ? (
          <div className="space-y-2">
            <h4 className={labelClass}>
              {t('automations.evidence.intentHeading', 'Intent & decisions')}
            </h4>
            {commitParts ? (
              <div className="space-y-1 rounded-md border border-border/60 bg-muted/25 px-3 py-2">
                <p className="font-medium text-foreground">{commitParts.subject}</p>
                {commitParts.why ? (
                  <p className="whitespace-pre-wrap text-muted-foreground">{commitParts.why}</p>
                ) : null}
              </div>
            ) : objective ? (
              <p className="text-muted-foreground">{objective}</p>
            ) : null}

            {resolvedHolds.length > 0 ? (
              <ul className="space-y-1.5">
                {resolvedHolds.map((item) => (
                  <li
                    key={item.taskId}
                    className="rounded-md border border-border/60 bg-muted/25 px-3 py-2"
                  >
                    <div className="flex items-start gap-1.5 font-medium text-foreground">
                      <MessageCircleQuestion
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span>{item.question}</span>
                    </div>
                    <p className="mt-1 pl-5 text-muted-foreground">{item.answer}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {gateVisits.length > 0 ? (
          <div className="space-y-2">
            <h4 className={labelClass}>
              {t('automations.evidence.checksHeading', 'Deterministic checks')}
            </h4>
            <ul className="space-y-1">
              {gateVisits.map((visit) => {
                const passed = visit.test ? didAutomationPrecheckPass(visit.test) : false
                const label = nodeNameById.get(visit.nodeId) ?? visit.nodeId
                return (
                  <li
                    key={visit.taskId}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {passed ? (
                        <CheckCircle2
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-status-success"
                        />
                      ) : (
                        <XCircle
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-destructive"
                        />
                      )}
                      <span className="shrink-0 font-medium text-foreground">{label}</span>
                      {visit.test?.command ? (
                        <code className="min-w-0 truncate font-mono text-2xs text-muted-foreground">
                          {visit.test.command}
                        </code>
                      ) : null}
                    </div>
                    {visit.round > 1 ? (
                      <span className="shrink-0 font-mono text-3xs text-muted-foreground">
                        {t('automations.evidence.round', 'round {{round}}', {
                          round: visit.round
                        })}
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ) : null}

        {reviewSummary ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className={labelClass}>
                {t('automations.evidence.reviewHeading', 'Code review')}
              </h4>
              <div className="flex flex-wrap items-center gap-1.5">
                {reviewSummary.model ? (
                  <Badge variant="outline">
                    <code className="font-mono">{reviewSummary.model}</code>
                  </Badge>
                ) : null}
                {reviewSummary.heterogeneous ? (
                  <Badge variant="secondary">
                    {t('automations.evidence.heterogeneous', 'Heterogeneous')}
                  </Badge>
                ) : null}
              </div>
            </div>
            {reviewSummary.findings.length > 0 ? (
              <ul className="space-y-1.5">
                {reviewSummary.findings.slice(0, 10).map((finding) => (
                  <li
                    key={`${finding.path}:${finding.line}:${finding.severity}:${finding.message}`}
                    className="space-y-1 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          finding.severity === 'critical' || finding.severity === 'high'
                            ? 'destructive'
                            : finding.severity === 'medium'
                              ? 'warning'
                              : 'outline'
                        }
                      >
                        {finding.severity}
                      </Badge>
                      <code className="font-mono text-2xs text-foreground">
                        {finding.path}:{finding.line}
                      </code>
                      <span className="text-3xs text-muted-foreground">{finding.category}</span>
                    </div>
                    <p className="text-muted-foreground">{finding.message}</p>
                    {finding.suggestion ? (
                      <p className="text-2xs text-foreground/80">{finding.suggestion}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                {t(
                  'automations.evidence.reviewClean',
                  'No blocking defects across {{count}} reviewed file(s).',
                  { count: reviewSummary.reviewedFiles }
                )}
              </p>
            )}
          </div>
        ) : null}

        {orderedPaths.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className={labelClass}>
                {t('automations.evidence.walkthroughHeading', 'Review order ({{count}} files)', {
                  count: orderedPaths.length
                })}
              </h4>
            </div>
            <ul className="space-y-1">
              {orderedPaths.slice(0, MAX_WALKTHROUGH_FILES).map((filePath) => {
                const sensitive = isProtectedChangePath(filePath)
                return (
                  <li
                    key={filePath}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/50 bg-muted/15 px-2.5 py-1"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-mono text-2xs text-foreground">
                      <FileCode2
                        aria-hidden="true"
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                      <span className="truncate">{filePath}</span>
                    </span>
                    {sensitive ? (
                      <Badge variant="warning" className="shrink-0">
                        {t('automations.evidence.highStakes', 'High-stakes')}
                      </Badge>
                    ) : null}
                  </li>
                )
              })}
            </ul>
            {orderedPaths.length > MAX_WALKTHROUGH_FILES ? (
              <p className="text-2xs text-muted-foreground">
                {t('automations.evidence.moreFiles', '+{{count}} more files', {
                  count: orderedPaths.length - MAX_WALKTHROUGH_FILES
                })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
