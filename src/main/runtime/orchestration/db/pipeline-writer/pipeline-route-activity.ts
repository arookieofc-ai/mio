import type {
  AutomationPipelineNode,
  PipelineExecution,
  PipelineVisit
} from '../../../../../shared/automations/automation-pipeline'
import {
  assessAnalysisShiftLeftAlignment,
  formatShiftLeftHoldRequirementError
} from '../../../../../shared/automations/shift-left-alignment'
import type { GitHubWorkflowEvidence } from '../../../../../shared/automations/github-workflow-gate'
import { sliceAtCodeUnitLimit } from '../../../../../shared/text/surrogate-safe-text-slice'
import type { OrchestrationDbConnection } from '../orchestration-db'
import type { TaskRow } from '../orchestration-records'
import { appendPipelineActivity } from '../tasks/pipeline-activity-store'
import type { PipelineRoute, PipelineRouteResult } from './pipeline-writer-protocol'

function githubPreview(
  github: GitHubWorkflowEvidence | undefined
): GitHubWorkflowEvidence | undefined {
  if (github?.kind !== 'checks') {
    return github
  }
  const checks = github.checks
    .filter((check) => check.state === github.state)
    .slice(0, 4)
    .map((check) => ({
      name: sliceAtCodeUnitLimit(check.name, 160),
      state: check.state,
      url: check.url && check.url.length <= 512 ? check.url : undefined
    }))
  return { ...github, checks }
}

export function recordPipelineRouteActivity(
  db: OrchestrationDbConnection,
  runId: string,
  state: PipelineExecution,
  visit: PipelineVisit,
  coordinatorReason?: string
): void {
  const route = visit.routeEvidence!
  const test = visit.test
  appendPipelineActivity(db, runId, visit.taskId, route.at, {
    kind: 'route',
    action: visit.rejected
      ? 'stop'
      : visit.hold
        ? 'wait'
        : route.reason === 'worker-failed'
          ? 'retry'
          : 'advance',
    by: route.by,
    reason: visit.rejected ? state.stopped : (visit.hold ?? coordinatorReason),
    next: visit.next,
    github: githubPreview(visit.github),
    test: test && {
      exitCode: test.exitCode,
      headSha: test.headSha,
      timedOut: test.timedOut,
      error: test.error && sliceAtCodeUnitLimit(test.error, 300)
    }
  })
}

export function resolvePipelineHoldAnswer(
  node: AutomationPipelineNode | undefined,
  visit: PipelineVisit,
  next: readonly string[],
  question: string | undefined,
  decision: PipelineRoute,
  taskResult: string | null | undefined
): void {
  if (node?.alignOnHighRisk && next.length > 0 && !question) {
    const alignment = assessAnalysisShiftLeftAlignment(taskResult ?? '')
    if (alignment.requiresAlignment) {
      throw new Error(formatShiftLeftHoldRequirementError(alignment))
    }
  }
  if (question && 'next' in decision && decision.reason?.trim()) {
    visit.resolvedHold = { question, answer: decision.reason.trim() }
  }
}

export function buildPipelineRouteResult(
  task: TaskRow,
  state: PipelineExecution,
  visit: PipelineVisit,
  decision: PipelineRoute
): PipelineRouteResult {
  const runtimeTarget = state.graph.runtimeTarget
  return {
    task,
    stopped: state.stopped,
    hold: visit.hold,
    ...(visit.resolvedHold && 'next' in decision ? { resolvedHold: visit.resolvedHold } : {}),
    ...(runtimeTarget && !runtimeTarget.connectionId ? { runtimeCwd: runtimeTarget.cwd } : {}),
    github: visit.github
  }
}
