import type { MioSessionId } from '../../../../../shared/agent-session/identity/mio-session-address'
import type { AutomationPipeline } from '../../../../../shared/automations/automation-pipeline'
import type {
  GitHubWorkflowEvidence,
  GitHubWorkflowIssue
} from '../../../../../shared/automations/github-workflow-gate'
import type {
  PipelineExecutionDefaults,
  PipelineNodeExecutionOverride,
  PipelineNodeOverrides
} from '../../../../../shared/automations/pipeline-node-execution'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../../../worker-threads/worker-thread-entry-path'
import { WorkerThreadRequestQueue } from '../../../../worker-threads/worker-thread-request-queue'
import { spawnWorkerThread } from '../../../../worker-threads/worker-thread-spawn'
import { OrchestrationError } from '../../orchestration-error'
import { recordWorkspaceIntentEntry } from '../../../../intent-ledger/intent-ledger-store'
import {
  capturePipelineHoldEvent,
  capturePipelineRunCreated,
  resolvePipelineAuthor,
  resolvePipelineTraceKey
} from '../../../../observability/trace-capture'
import { readPipelineExecution } from '../tasks/pipeline-execution'
import type { OrchestrationDb } from '../orchestration-db'
import type { PipelineRuntimeTarget } from '../../../../../shared/automations/pipeline-runtime'
import type {
  PipelineCoordinator,
  PipelineOverrideResult,
  PipelineRoute,
  PipelineRouteResult,
  PipelineRuntimeReport,
  PipelineWrite,
  PipelineWriteRequest,
  PipelineWriteResponse
} from './pipeline-writer-protocol'

const queue = new WorkerThreadRequestQueue<PipelineWriteRequest, PipelineWriteResponse>({
  factory: () =>
    spawnWorkerThread(
      resolveWorkerThreadEntryPath(currentWorkerEntryLayout(__dirname), 'pipeline-writer-entry.js'),
      { name: 'mio-pipeline-writer' }
    ),
  idleTeardownMs: 60_000,
  maxConsecutiveDeaths: 2,
  queueCap: {
    maxQueuedCalls: 100,
    describeFull: () => 'Too many workflow writes are waiting.'
  },
  awaitRetirement: true,
  createUnavailableError: (message) => new Error(`Workflow write unavailable: ${message}`),
  describeTimeout: (ms) => `The workflow writer timed out after ${ms}ms.`,
  describeExit: (code) => `The workflow writer exited with code ${code}.`,
  describeCrashLoop: (error) => `The workflow writer exited repeatedly: ${error}`,
  onUnavailable: (error) => console.error('[orchestration] workflow writer unavailable:', error)
})

const connections = new WeakMap<OrchestrationDb, Pick<PipelineWriteRequest, 'path' | 'closed'>>()

async function sendPipelineWrite(
  db: OrchestrationDb,
  write: PipelineWrite
): Promise<PipelineRouteResult | PipelineOverrideResult | null> {
  if (db.isClosed) {
    throw new Error('The workflow database is closed.')
  }
  let connection = connections.get(db)
  if (!connection) {
    const path = db.filePath
    if (!path) {
      throw new Error('Workflow writes require a file-backed database.')
    }
    const closed = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
    db.onClose(() => {
      Atomics.store(closed, 0, 1)
    })
    connection = { path, closed }
    connections.set(db, connection)
  }
  // The deadline includes a cold start and SQLite's five-second lock wait.
  const response = await queue.dispatch((id) => ({ id, ...connection, write }), 10_000)
  if (!response.ok) {
    throw response.code
      ? new OrchestrationError(response.code, response.error, { effectsApplied: false })
      : new Error(response.error)
  }
  return response.result
}

export async function createPipelineTasks(
  db: OrchestrationDb,
  runId: string,
  sessionId: MioSessionId,
  objective: string,
  pipeline: AutomationPipeline,
  context: string,
  githubIssue?: GitHubWorkflowIssue,
  runtimeTarget?: PipelineRuntimeTarget,
  defaults?: PipelineExecutionDefaults,
  overrides?: PipelineNodeOverrides
): Promise<void> {
  await sendPipelineWrite(db, {
    kind: 'create',
    runId,
    sessionId,
    objective,
    pipeline,
    context,
    githubIssue,
    runtimeTarget,
    defaults,
    overrides
  })
  capturePipelineRunCreated({
    runId,
    sessionId,
    objective,
    githubIssue,
    worktreePath: runtimeTarget?.cwd,
    agent: defaults?.agent,
    model: defaults?.model,
    effort: defaults?.effort
  })
}

function notifyPipelineTopologyChanged(db: OrchestrationDb, runId: string): void {
  if (!db.isClosed) {
    db.crewChanges.notify(new Set(['topology']))
    const session = db.getRun(runId)?.coordinator_mio_session_id
    if (session) {
      db.sessionWorkersListener?.(session)
    }
  }
}

export async function routePipelineVisit(
  db: OrchestrationDb,
  run: PipelineCoordinator,
  taskId: string,
  decision: PipelineRoute,
  github?: GitHubWorkflowEvidence,
  automatic?: PipelineRuntimeReport
): Promise<PipelineRouteResult> {
  const result = await sendPipelineWrite(db, {
    kind: 'route',
    run,
    taskId,
    decision,
    github,
    automatic
  })
  if (!result || !('task' in result)) {
    throw new Error('Missing workflow route result.')
  }
  const execution = !db.isClosed ? readPipelineExecution(db, run.id) : null
  const githubIssue = execution?.graph.githubIssue
  const author = execution ? resolvePipelineAuthor(execution.graph) : {}
  const visitNodeId = execution?.visits.find((entry) => entry.taskId === taskId)?.nodeId
  if (result.hold) {
    capturePipelineHoldEvent({
      runId: run.id,
      taskId,
      nodeId: visitNodeId,
      githubIssue,
      worktreePath: result.runtimeCwd,
      kind: 'hold.opened',
      question: result.hold
    })
  }
  if (result.resolvedHold && result.runtimeCwd) {
    capturePipelineHoldEvent({
      runId: run.id,
      taskId,
      nodeId: visitNodeId,
      githubIssue,
      worktreePath: result.runtimeCwd,
      kind: 'hold.resolved',
      question: result.resolvedHold.question,
      answer: result.resolvedHold.answer
    })
    // Capture human decisions made on held workflow questions for future runs in this workspace.
    void recordWorkspaceIntentEntry(result.runtimeCwd, {
      source: 'hold-decision',
      paths: [],
      decision: result.resolvedHold.answer,
      why: result.resolvedHold.question,
      runId: run.id,
      issueKey: resolvePipelineTraceKey(run.id, githubIssue),
      agent: author.agent,
      model: author.model
    }).catch(() => {})
  }
  notifyPipelineTopologyChanged(db, run.id)
  return result
}

export async function overridePipelineNode(
  db: OrchestrationDb,
  run: PipelineCoordinator,
  nodeId: string,
  override: PipelineNodeExecutionOverride | null
): Promise<PipelineOverrideResult> {
  const result = await sendPipelineWrite(db, {
    kind: 'override',
    run,
    nodeId,
    override
  })
  if (!result || !('nodeId' in result)) {
    throw new Error('Missing workflow override result.')
  }
  notifyPipelineTopologyChanged(db, run.id)
  return result
}
