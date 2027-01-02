import { useMemo, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/class-names'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import {
  CircleCheck,
  CirclePlay,
  GitBranch,
  GitMerge,
  Route,
  ShieldCheck,
  Wrench
} from 'lucide-react'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import type { PipelineActivity } from '../../../../../shared/automations/pipeline-activity'
import type { AutomationAuthorityRef } from '../../../../../shared/automations/ownership/automation-owner-ref'
import { didAutomationPrecheckPass } from '../../../../../shared/automations/launch/automation-precheck'
import type { OrchestrationSessionWorker } from '../../../../../shared/orchestration-session-workers'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { formatAutomationDateTime } from '../automation-page-parts'
import { githubWorkflowEvidenceLabel } from './GitHubWorkflowRunEvidence'
import type { PipelineRunTasks } from './PipelineRunTrace'
import { usePipelineActivity } from './use-pipeline-activity'
import {
  buildPipelineActivityLaneModel,
  pipelineActivityLaneRail,
  type PipelineActivityKind
} from './pipeline-activity-lane-model'

function eventLabel(t: Translate, event: PipelineActivity): string {
  if (event.kind === 'task') {
    switch (event.status) {
      case 'dispatched':
        return t('automations.pipeline.dispatched', 'Worker dispatched')
      case 'blocked':
        return t('automations.pipeline.blocked', 'Blocked')
      case 'failed':
        return t('automations.pipeline.activity.workerFailed', 'Worker failed')
      case 'completed':
        return t('bots.activity.completed', 'Completed')
    }
  }
  if (event.kind === 'test-started') {
    return t('automations.pipeline.activity.testStarted', 'Tests started')
  }
  if (event.action === 'stop') {
    return t('automations.pipeline.limitReached', 'Route stopped at visit limit')
  }
  if (event.action === 'retry') {
    return t('automations.pipeline.retryScheduled', 'Mio scheduled another worker attempt')
  }
  if (event.test) {
    return didAutomationPrecheckPass(event.test)
      ? t('automations.pipeline.test.passed', 'Tests passed')
      : t('automations.pipeline.test.failed', 'Tests failed')
  }
  if (event.github) {
    return githubWorkflowEvidenceLabel(t, event.github)
  }
  if (event.action === 'wait') {
    return t('automations.pipeline.activity.held', 'Run paused at this node')
  }
  return event.next?.length
    ? t('automations.pipeline.activity.routed', 'Route selected')
    : t('automations.pipeline.branchEnded', 'Branch ended')
}

const ACTIVITY_KINDS = [
  'spawn',
  'handoff',
  'tool',
  'approval',
  'route',
  'status'
] as const satisfies readonly PipelineActivityKind[]

const KIND_ICONS: Record<PipelineActivityKind, typeof Wrench> = {
  spawn: CirclePlay,
  handoff: Route,
  tool: Wrench,
  approval: ShieldCheck,
  route: GitBranch,
  status: CircleCheck
}

function isActivityKind(value: string): value is PipelineActivityKind {
  return ACTIVITY_KINDS.some((kind) => kind === value)
}

/** A narrow monochrome lane rail; the icon names the dependency shape, never a Git branch. */
function PipelineActivityLaneRail({
  laneIndex,
  rail,
  kind
}: {
  laneIndex: number
  rail: 'branch' | 'merge' | 'start'
  kind: PipelineActivityKind
}): JSX.Element {
  const Icon = kind === 'status' ? CircleCheck : rail === 'merge' ? GitMerge : GitBranch
  return (
    <span
      aria-hidden="true"
      className="absolute -start-[7px] top-0.5 flex flex-col items-center gap-0.5"
    >
      <span className="flex size-3 items-center justify-center rounded-full border border-border bg-background">
        <Icon className="size-2 text-muted-foreground" />
      </span>
      <span className="text-3xs leading-none text-muted-foreground tabular-nums">
        {laneIndex + 1}
      </span>
    </span>
  )
}

function PipelineActivityKindBadge({
  kind,
  label
}: {
  kind: PipelineActivityKind
  label: string
}): JSX.Element {
  const Icon = KIND_ICONS[kind]
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-1 text-3xs text-muted-foreground">
      <Icon aria-hidden="true" className="size-2.5" />
      {label}
    </span>
  )
}

export function PipelineActivityTimeline({
  authority,
  target,
  runId,
  snapshot,
  workers,
  revision
}: {
  authority: AutomationAuthorityRef
  target: RuntimeClientTarget
  runId: string
  snapshot: PipelineRunTasks
  workers?: readonly OrchestrationSessionWorker[]
  revision: number
}) {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [kindFilter, setKindFilter] = useState<PipelineActivityKind | 'all'>('all')
  const refresh = useMemo(() => ({ snapshot, revision }), [snapshot, revision])
  const { page, error, loadingOlder, loadOlder } = usePipelineActivity({
    target,
    runId,
    pairingRevision: authority.kind === 'runtime' ? authority.pairingRevision : undefined,
    revision: refresh
  })
  if (!error && !page?.events.length) {
    return null
  }
  const visits = new Map(snapshot.pipeline?.visits.map((visit) => [visit.taskId, visit]))
  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]))
  const nodes = new Map(
    snapshot.pipeline?.graph.nodes.map((node) => [node.id, node.name ?? node.id])
  )
  const agents = new Map(workers?.map((worker) => [worker.dispatchId, worker.agent]))
  const laneModel = buildPipelineActivityLaneModel({
    events: page?.events ?? [],
    visits: snapshot.pipeline?.visits ?? [],
    nodeNames: nodes
  })
  const visibleRows =
    kindFilter === 'all' ? laneModel.rows : laneModel.rows.filter((row) => row.kind === kindFilter)
  const kindLabels: Record<PipelineActivityKind, string> = {
    spawn: t('automations.pipeline.activity.kind.spawn', 'Spawn'),
    handoff: t('automations.pipeline.activity.kind.handoff', 'Handoff'),
    tool: t('automations.pipeline.activity.kind.tool', 'Test or check'),
    approval: t('automations.pipeline.activity.kind.approval', 'Decision'),
    route: t('automations.pipeline.activity.kind.route', 'Route'),
    status: t('automations.pipeline.activity.kind.status', 'Status')
  }
  return (
    <div className="grid gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">
          {t('automations.pipeline.activity.title', 'Run timeline')}
        </h4>
        <SegmentedControl
          ariaLabel={t('automations.pipeline.activity.filter', 'Filter events')}
          value={kindFilter}
          onValueChange={(value) => setKindFilter(isActivityKind(value) ? value : 'all')}
          size="xs"
          wrap
          options={[
            { value: 'all', label: t('automations.pipeline.activity.kind.all', 'All') },
            ...ACTIVITY_KINDS.filter((kind) => laneModel.counts[kind] > 0).map((kind) => ({
              value: kind,
              label: kindLabels[kind]
            }))
          ]}
        />
      </div>
      {error && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('automations.pipeline.activity.unavailable', 'Could not refresh the run timeline.')}
        </p>
      )}
      <ol className="ms-1 border-s">
        {visibleRows.map(({ event, kind, laneIndex }) => {
          const visit = visits.get(event.taskId)
          const node = visit
            ? (nodes.get(visit.nodeId) ?? visit.nodeId)
            : (tasks.get(event.taskId)?.task_title ?? event.taskId)
          return (
            <li key={event.sequence} className="relative pb-3 ps-4 last:pb-0">
              <PipelineActivityLaneRail
                laneIndex={laneIndex}
                rail={pipelineActivityLaneRail(visit)}
                kind={kind}
              />
              <PipelineActivityRow
                event={event}
                node={node}
                round={visit?.round}
                nodes={nodes}
                kind={kind}
                kindLabel={kindLabels[kind]}
                agent={
                  event.kind === 'task' && event.dispatchId
                    ? agents.get(event.dispatchId)
                    : undefined
                }
                t={t}
                intlLocale={intlLocale}
              />
            </li>
          )
        })}
      </ol>
      {page?.before != null && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          disabled={loadingOlder}
          onClick={loadOlder}
        >
          {t('automations.pipeline.activity.older', 'Load earlier events')}
        </Button>
      )}
    </div>
  )
}

function PipelineActivityRow(props: {
  event: PipelineActivity
  node: string
  round?: number
  nodes: Map<string, string>
  kind: PipelineActivityKind
  kindLabel: string
  agent?: string | null
  t: Translate
  intlLocale: string
}) {
  const { event, round, nodes, t } = props
  const route = event.kind === 'route' ? event : undefined
  const failure =
    (event.kind === 'task' && event.status === 'failed') ||
    route?.action === 'stop' ||
    route?.github?.state === 'failed' ||
    (route?.test && !didAutomationPrecheckPass(route.test))
  const detail = event.kind === 'task' ? event.detail : route?.reason
  const sha = route?.github?.headSha ?? route?.test?.headSha
  const actor =
    route?.by === 'mio'
      ? 'Mio'
      : route?.by === 'coordinator'
        ? t('automations.pipeline.actor.coordinator', 'Coordinator')
        : props.agent
  return (
    <>
      <span
        aria-hidden
        className={cn(
          'absolute -start-1 top-1.5 size-2 rounded-full ring-2 ring-background',
          failure ? 'bg-destructive' : 'bg-muted-foreground'
        )}
      />
      <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <p className={cn('min-w-0 wrap-break-word font-medium', failure && 'text-destructive')}>
          {eventLabel(t, event)}
        </p>
        <PipelineActivityKindBadge kind={props.kind} label={props.kindLabel} />
        <span className="min-w-0 wrap-break-word text-xs text-muted-foreground">
          {props.node}
          {round !== undefined &&
            ` · ${t('automations.pipeline.round', 'Round {{round}}', { round })}`}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <time dateTime={new Date(event.at).toISOString()}>
          {formatAutomationDateTime(event.at, t, props.intlLocale)}
        </time>
        {actor && <span>{actor}</span>}
        {route?.github && <span>#{route.github.number}</span>}
        {sha && <code title={sha}>{sha.slice(0, 12)}</code>}
        {route?.test && (
          <span>
            {route.test.exitCode === null
              ? t('automations.pipeline.test.incomplete', 'Test did not finish')
              : t('automations.pipeline.test.exit', 'Exit code {{code}}', {
                  code: route.test.exitCode
                })}
          </span>
        )}
      </div>
      {detail && <p className="wrap-break-word text-xs text-muted-foreground">{detail}</p>}
      {route?.test?.error && (
        <p className="wrap-break-word text-xs text-muted-foreground">{route.test.error}</p>
      )}
      {route?.github?.kind === 'checks' && route.github.state === 'failed' && (
        <ul className="grid gap-1 py-0.5 text-xs">
          {route.github.checks.map((check) => (
            <li key={check.name} className="wrap-break-word">
              {check.url?.startsWith('https://') ? (
                <a
                  className="text-primary underline underline-offset-4"
                  href={check.url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={openAppHttpLinkFromAnchor}
                >
                  {check.name}
                </a>
              ) : (
                check.name
              )}
            </li>
          ))}
        </ul>
      )}
      {!!route?.next?.length && (
        <p className="wrap-break-word text-xs text-muted-foreground">
          {t('automations.pipeline.activity.next', 'Next · {{nodes}}', {
            nodes: route.next.map((id) => nodes.get(id) ?? id).join(', ')
          })}
        </p>
      )}
    </>
  )
}
