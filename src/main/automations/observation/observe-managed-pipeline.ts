import { runtimePipelineNode } from '../../../shared/automations/pipeline-runtime'
import {
  pipelineWorkerCanRetry,
  pipelineWorkerFailureStops,
  type PipelineExecution
} from '../../../shared/automations/automation-pipeline'
import { didAutomationPrecheckPass } from '../../../shared/automations/launch/automation-precheck'
import { addPRRefreshOutcomeObserver } from '../../github/pull-requests/refresh/pr-refresh-coordinator'
import type { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import { routePipelineVisit } from '../../runtime/orchestration/db/pipeline-writer/pipeline-writer-client'
import { readPipelineExecution } from '../../runtime/orchestration/db/tasks/pipeline-execution'
import { executePipelineGitHubGate, samePipelineGitHubHold } from './pipeline-github-execution'
import { failedPrecheckResult } from '../dispatch/precheck-runner'
import { executeRegressionGate } from './bugfix-regression-gate'
import { executeProjectWorkflowGate } from './project-workflow-gates'
import type { ProjectWorkflowRuntime } from './workflow-git-target'
import { executePipelineTest, pipelineTestReport } from './pipeline-test-execution'
import {
  capturePipelineGitHubPrLink,
  capturePipelineTestOutcome
} from '../../observability/trace-capture'

const QUIET_RECHECK_MS = 45_000

function hasManagedWork(state: PipelineExecution): boolean {
  return state.graph.nodes.some((node) => runtimePipelineNode(node) || node.workerAttempts)
}

export async function advanceManagedPipeline(
  db: OrchestrationDb,
  runId: string,
  signal: AbortSignal,
  runtime?: ProjectWorkflowRuntime
) {
  signal.throwIfAborted()
  const state = readPipelineExecution(db, runId)
  const run = db.getRunRaw(runId)
  if (!state || state.stopped || !run || !hasManagedWork(state)) {
    return { advanced: false }
  }
  const tasks = new Map(db.listTasks({ runId }).map((task) => [task.id, task]))
  const failed = state.visits.filter((visit) => tasks.get(visit.taskId)?.status === 'failed')
  if (failed.some((visit) => pipelineWorkerFailureStops(state, visit))) {
    return { advanced: false }
  }
  const retry = failed.find((visit) => pipelineWorkerCanRetry(state, visit))
  if (retry) {
    await routePipelineVisit(db, run, retry.taskId, { retryWorker: true })
    return { advanced: true }
  }
  let waitingRepository: string | undefined
  for (const visit of state.visits) {
    if (visit.next || visit.rejected) {
      continue
    }
    const node = state.graph.nodes.find((item) => item.id === visit.nodeId)
    const status = tasks.get(visit.taskId)?.status
    if (node?.testGate && status === 'ready') {
      const gate = node.testGate
      const interrupted =
        'workingTree' in gate && gate.replay === 'never' && visit.testStartedAt !== undefined
      const error =
        'The host stopped before recording the command result. Check the workspace before retrying.'
      if (!interrupted) {
        await routePipelineVisit(db, run, visit.taskId, { startTest: true })
      }
      signal.throwIfAborted()
      const test = interrupted
        ? failedPrecheckResult(gate, visit.testStartedAt!, error)
        : 'regression' in gate
          ? await executeRegressionGate(gate, state, visit, signal, runtime)
          : 'workingTree' in gate
            ? await executeProjectWorkflowGate(
                gate,
                state.graph,
                tasks.get(visit.parents.at(-1) ?? '')?.result,
                { runId, taskId: visit.taskId },
                signal,
                runtime
              )
            : await executePipelineTest(gate, state.graph.runtimeTarget, signal)
      signal.throwIfAborted()
      const passed = didAutomationPrecheckPass(test)
      const exhausted =
        'workingTree' in gate && gate.maxAttempts !== undefined && visit.round >= gate.maxAttempts
      const next = passed ? gate.passed : exhausted ? undefined : gate.failed
      await routePipelineVisit(
        db,
        run,
        visit.taskId,
        interrupted || (!passed && !next)
          ? {
              stopTest: test.error ?? 'The workspace command failed. Review its output in the Run.'
            }
          : { next: next ? [next] : [] },
        undefined,
        { result: pipelineTestReport(test), test }
      )
      capturePipelineTestOutcome({ runId, state, visit, test })
      return { advanced: true }
    }
    if (node?.githubGate?.automatic && (status === 'ready' || status === 'completed')) {
      const decision = await executePipelineGitHubGate(state, visit, node.githubGate, signal)
      signal.throwIfAborted()
      if (!samePipelineGitHubHold(visit, decision)) {
        await routePipelineVisit(db, run, visit.taskId, decision.route, decision.evidence, {
          result: 'Mio verifies this gate using GitHub.'
        })
        if (decision.evidence) {
          capturePipelineGitHubPrLink({
            runId,
            githubIssue: state.graph.githubIssue,
            evidence: decision.evidence
          })
        }
      }
      if ('next' in decision.route) {
        return { advanced: true }
      }
      waitingRepository = state.graph.githubIssue?.repository
    }
  }
  return { advanced: false, waitingRepository }
}

export function observeManagedPipeline(input: {
  db: OrchestrationDb
  runId: string
  signal: AbortSignal
  onAdvance(): Promise<void>
  onError(error: unknown): void
  runtime?: ProjectWorkflowRuntime
}): () => void {
  const state = readPipelineExecution(input.db, input.runId)
  if (!state || !hasManagedWork(state)) {
    return () => {}
  }
  const controller = new AbortController()
  const signal = AbortSignal.any([input.signal, controller.signal])
  let busy = false
  let dirty = false
  let waitingRepository: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const reconcile = async () => {
    try {
      while (dirty && !signal.aborted) {
        dirty = false
        const state = await advanceManagedPipeline(input.db, input.runId, signal, input.runtime)
        waitingRepository = state.waitingRepository
        if (state.advanced) {
          signal.throwIfAborted()
          await input.onAdvance()
          dirty = true
        }
      }
    } catch (error) {
      if (!signal.aborted) {
        input.onError(error)
      }
    } finally {
      busy = false
      if (waitingRepository && !signal.aborted) {
        // Quiet workflows may have no chat or Explorer watch. Reconcile their saved visit as well.
        timer = setTimeout(wake, QUIET_RECHECK_MS)
        timer.unref()
      }
    }
  }
  const wake = () => {
    if (signal.aborted) {
      return
    }
    dirty = true
    if (!busy) {
      busy = true
      clearTimeout(timer)
      queueMicrotask(() => void reconcile())
    }
  }
  const stopTopology = input.db.crewChanges.subscribe((change) => {
    if (change.has('topology')) {
      wake()
    }
  })
  const stopGitHub = addPRRefreshOutcomeObserver((_candidate, outcome) => {
    if (
      waitingRepository &&
      outcome.kind === 'found' &&
      outcome.pr.url.toLowerCase().startsWith(`https://github.com/${waitingRepository}/pull/`)
    ) {
      wake()
    }
  })
  wake()
  return () => {
    controller.abort()
    clearTimeout(timer)
    stopTopology()
    stopGitHub()
  }
}
