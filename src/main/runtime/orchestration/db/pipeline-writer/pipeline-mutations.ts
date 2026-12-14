import type { MioSessionId } from '../../../../../shared/agent-session/identity/mio-session-address'
import {
  bindRunRegressionAcceptance,
  declinedDefectReason
} from '../../../../automations/observation/run-regression-acceptance'
import {
  AutomationPipelineSchema,
  pipelineGraph,
  pipelineWorkerFailureStops,
  type AutomationPipeline,
  type PipelineExecution,
  type PipelineVisit
} from '../../../../../shared/automations/automation-pipeline'
import type {
  GitHubWorkflowEvidence,
  GitHubWorkflowIssue
} from '../../../../../shared/automations/github-workflow-gate'
import {
  normalizePipelineExecutionDefaults,
  validatePipelineExecution,
  type PipelineExecutionDefaults,
  type PipelineNodeOverrides
} from '../../../../../shared/automations/pipeline-node-execution'
import { runLifecycleWriteTransaction } from '../lifecycle-write-transaction-runner'
import { transitionLifecycleWithDb } from '../lifecycle-transition'
import {
  runtimePipelineNode,
  type PipelineRuntimeTarget
} from '../../../../../shared/automations/pipeline-runtime'
import { readPipelineExecution } from '../tasks/pipeline-execution'
import { appendPipelineActivity } from '../tasks/pipeline-activity-store'
import {
  buildPipelineRouteResult,
  recordPipelineRouteActivity,
  resolvePipelineHoldAnswer
} from './pipeline-route-activity'
import type {
  PipelineCoordinator,
  PipelineRoute,
  PipelineRouteResult,
  PipelineRuntimeReport
} from './pipeline-writer-protocol'
import { assertPipelineCoordinatorFence } from './pipeline-node-override'
import {
  eventContext,
  assertRecordedRoute,
  retryFailedWorker,
  saveVisits,
  startVisit,
  type PipelineWriteStore
} from './pipeline-visit-store'

export { overridePipelineNode } from './pipeline-node-override'

export function createPipelineTasks(
  db: PipelineWriteStore,
  runId: string,
  sessionId: MioSessionId,
  objective: string,
  pipeline: AutomationPipeline,
  context: string,
  assertOpen: () => void = () => {},
  githubIssue?: GitHubWorkflowIssue,
  runtimeTarget?: PipelineRuntimeTarget,
  defaults?: PipelineExecutionDefaults,
  overrides?: PipelineNodeOverrides
): void {
  runLifecycleWriteTransaction(db.db, 'create_pipeline', () => {
    assertOpen()
    const existing = db.getRunRaw(runId)
    if (existing?.coordinator_mio_session_id === sessionId) {
      return
    }
    const parsed = AutomationPipelineSchema.parse(pipeline)
    const normalizedDefaults = defaults ? normalizePipelineExecutionDefaults(defaults) : undefined
    const normalizedOverrides =
      overrides && Object.keys(overrides).length > 0 ? overrides : undefined
    validatePipelineExecution(parsed.nodes, normalizedDefaults, normalizedOverrides)
    const graph = {
      ...pipelineGraph(parsed),
      ...(githubIssue ? { githubIssue } : {}),
      ...(runtimeTarget ? { runtimeTarget } : {}),
      ...(normalizedDefaults ? { defaults: normalizedDefaults } : {}),
      ...(normalizedOverrides ? { overrides: normalizedOverrides } : {})
    }
    if (!githubIssue && graph.nodes.some((node) => node.githubGate)) {
      throw new Error('GitHub workflow gates require a GitHub issue event.')
    }
    db.insertRunRow(runId, {
      objective,
      coordinatorHandle: null,
      coordinatorPaneKey: null,
      coordinatorMioSessionId: sessionId
    })
    const state: PipelineExecution = { graph, visits: [] }
    for (const id of graph.entry) {
      startVisit(db, runId, state, context, id, [])
    }
    db.db
      .prepare(
        'INSERT INTO automation_pipeline_executions(run_id, graph, event_context, visits) VALUES (?, ?, ?, ?)'
      )
      .run(runId, JSON.stringify(graph), context, JSON.stringify(state.visits))
    assertOpen()
  })
}

// Each all-input visit consumes one previously unused arrival on every incoming edge.
function arrivalParents(
  state: PipelineExecution,
  source: PipelineVisit,
  to: string
): string[] | undefined {
  if (state.graph.nodes.find((node) => node.id === to)?.join !== 'all') {
    return [source.taskId]
  }
  const used = new Set(
    state.visits.filter((visit) => visit.nodeId === to).flatMap((visit) => visit.parents)
  )
  const parents: string[] = []
  for (const edge of state.graph.edges.filter((edge) => edge.to === to)) {
    const arrival = state.visits.find(
      (visit) =>
        visit.nodeId === edge.from &&
        visit.next?.includes(to) &&
        !used.has(visit.taskId) &&
        visit.routeEvidence?.reason !== 'worker-failed'
    )
    if (!arrival) {
      return undefined
    }
    parents.push(arrival.taskId)
  }
  return parents
}

export function routePipelineVisit(
  db: PipelineWriteStore,
  run: PipelineCoordinator,
  taskId: string,
  decision: PipelineRoute,
  assertOpen: () => void = () => {},
  github?: GitHubWorkflowEvidence,
  automatic?: PipelineRuntimeReport
): PipelineRouteResult {
  const runId = run.id
  return runLifecycleWriteTransaction(db.db, 'route_pipeline', () => {
    assertOpen()
    assertPipelineCoordinatorFence(db, run)
    const state = readPipelineExecution(db, runId)
    const visit = state?.visits.find((entry) => entry.taskId === taskId)
    const task = db.getTask(taskId)
    if (!state || !visit || task?.run_id !== runId) {
      throw new Error('Unknown workflow visit.')
    }
    if ('retryWorker' in decision) {
      retryFailedWorker(db, runId, state, visit)
      assertOpen()
      return { task, stopped: state.stopped }
    }
    const node = state.graph.nodes.find((entry) => entry.id === visit.nodeId)
    if ('startTest' in decision) {
      if (
        !node?.testGate ||
        visit.next ||
        visit.rejected ||
        state.stopped ||
        task.status !== 'ready' ||
        ('workingTree' in node.testGate &&
          node.testGate.replay === 'never' &&
          visit.testStartedAt !== undefined)
      ) {
        throw new Error('This workflow test is not ready to start.')
      }
      visit.testStartedAt = Date.now()
      appendPipelineActivity(db, runId, taskId, visit.testStartedAt, { kind: 'test-started' })
      saveVisits(db, runId, state)
      assertOpen()
      return { task, stopped: state.stopped }
    }
    if (runtimePipelineNode(node) !== Boolean(automatic)) {
      throw new Error('This workflow visit is managed by Mio.')
    }
    const next = 'next' in decision ? [...decision.next].sort() : undefined
    const recorded = visit.rejected ?? visit.next
    if (recorded) {
      assertRecordedRoute(visit, recorded, next, decision)
      return { task, stopped: state.stopped, github: visit.github }
    }
    if (state.stopped) {
      throw new Error(state.stopped)
    }
    if (
      'hold' in decision &&
      !automatic &&
      !github &&
      visit.hold === decision.hold &&
      visit.routeEvidence?.by === 'coordinator'
    ) {
      return { task, stopped: state.stopped, hold: visit.hold, github: visit.github }
    }
    if (task.status !== 'completed' && !(automatic && task.status === 'ready')) {
      throw new Error('Route a visit after its worker completes.')
    }
    const outgoing = state.graph.edges.filter((edge) => edge.from === visit.nodeId)
    const workingTreeTest = node?.testGate && 'workingTree' in node.testGate
    if ('stopTest' in decision && (!workingTreeTest || !automatic?.test)) {
      throw new Error('Only a managed workspace test can stop here.')
    }
    if (!outgoing.length && !workingTreeTest) {
      throw new Error('This visit ends its branch automatically.')
    }
    if (
      db
        .listTasks({ runId, status: 'failed' })
        .some((failed) =>
          state.visits.some(
            (entry) => entry.taskId === failed.id && pipelineWorkerFailureStops(state, entry)
          )
        )
    ) {
      throw new Error('A task failed in this workflow.')
    }
    const gate = node?.githubGate
    if (gate && next && (!github || github.kind !== gate.kind)) {
      throw new Error('Verify the GitHub gate before routing this visit.')
    }
    if (github) {
      if (
        !gate ||
        github.kind !== gate.kind ||
        state.visits.some((other) => other.github && other.github.number !== github.number)
      ) {
        throw new Error('This workflow is already bound to a different pull request.')
      }
      visit.github = github
    }
    if (automatic && task.status === 'ready') {
      transitionLifecycleWithDb(db.db, {
        entity: 'task',
        id: taskId,
        from: 'ready',
        to: 'completed',
        projection: { result: automatic.result, completed_at: new Date().toISOString() }
      })
    }
    if (automatic?.test) {
      visit.test = automatic.test
    }
    visit.routeEvidence = { by: automatic || github ? 'mio' : 'coordinator', at: Date.now() }
    delete visit.awaitingGitHubChecks
    const stop =
      'stopTest' in decision
        ? decision.stopTest
        : !automatic && 'next' in decision && declinedDefectReason(state, visit, decision)
    if (stop) {
      visit.rejected = []
      state.stopped = stop
      delete visit.hold
    } else if ('hold' in decision) {
      visit.hold = decision.hold
      if (github?.kind === 'checks' && github.state === 'pending') {
        visit.awaitingGitHubChecks = true
      }
    } else if (next) {
      if (
        new Set(next).size !== next.length ||
        next.some((id) => !outgoing.some((edge) => edge.to === id))
      ) {
        throw new Error('Choose distinct targets of outgoing edges.')
      }
      if (!automatic && 'next' in decision) {
        bindRunRegressionAcceptance(state, visit, next, decision.acceptance, task.result)
      }
      const question = visit.hold
      resolvePipelineHoldAnswer(node, visit, next, question, decision, task.result)
      visit.next = next
      delete visit.hold
      const starts = next.flatMap((id) => {
        const parents = arrivalParents(state, visit, id)
        return parents ? [{ id, parents }] : []
      })
      if (state.visits.length + starts.length > state.graph.maxSteps) {
        delete visit.next
        visit.rejected = next
        state.stopped = `The requested route would exceed the workflow limit of ${state.graph.maxSteps} visits. No visits were added.`
      } else if (starts.length) {
        const context = eventContext(db, runId, question, decision)
        for (const { id, parents } of starts) {
          startVisit(db, runId, state, context, id, parents)
        }
      }
    }
    recordPipelineRouteActivity(
      db,
      runId,
      state,
      visit,
      'next' in decision ? decision.reason : undefined
    )
    saveVisits(db, runId, state)
    assertOpen()
    return buildPipelineRouteResult(db.getTask(taskId)!, state, visit, decision)
  })
}
