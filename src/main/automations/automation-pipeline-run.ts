import {
  formatIntentLedgerPromptSection,
  selectRelevantIntentEntries
} from '../../shared/intent-ledger/intent-ledger'
import { readWorkspaceIntentLedger } from '../intent-ledger/intent-ledger-store'
import { captureAutomationRunMessage } from './automation-run-message-capture'
import { automationRunMemoryLabel } from '../bots/bot-turn-source'
import { randomUUID } from 'node:crypto'
import { githubWorkflowIssueFromUrl } from '../../shared/automations/github-workflow-gate'
import { runtimePipelineNode } from '../../shared/automations/pipeline-runtime'
import { COORDINATOR_SHIFT_LEFT_ALIGNMENT_RULE } from '../../shared/automations/shift-left-alignment'
import { COORDINATOR_PARALLEL_OWNERSHIP_RULE } from '../../shared/orchestration/parallel-merge-preflight'
import {
  pipelineWorkerFailureStops,
  type AutomationPipeline
} from '../../shared/automations/automation-pipeline'
import {
  formatPipelineNodeExecution,
  formatPipelineWorkerStartFlags,
  pipelineExecutionDefaultsFromBot,
  resolvePipelineNodeExecution,
  type PipelineExecutionDefaults,
  type PipelineNodeOverrides
} from '../../shared/automations/pipeline-node-execution'
import { summarizePipelineRun } from '../../shared/automations/pipeline-run-summary'
import { githubWorkflowIssueUrl } from '../../shared/automations/workflow-issue-selection'
import { createMioSessionId } from '../../shared/agent-session/identity/mio-session-address'
import { createPipelineTasks } from '../runtime/orchestration/db/pipeline-writer/pipeline-writer-client'
import { readPipelineExecution } from '../runtime/orchestration/db/tasks/pipeline-execution'
import type { AutomationBotLauncher } from './launch/automation-launch'
import { createAutomationOutputSnapshotBuffer } from './launch/automation-launch'
import type { BotAutomationSessions } from './bot-automation-launch'
import { OWNER_ACTS_FOR } from '../../shared/bots/bot-acts-for'
import {
  automationDeadlinePrompt,
  automationEventAsker,
  automationRunPrompt
} from './automation-event-prompt'
import { automationRunOperationId } from './launch/automation-run-operation'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { AutomationRunCompletionObservation } from './observation/run-completion-watcher'
import type { ProjectWorkflowRuntime } from './observation/workflow-git-target'
import { observeManagedPipeline } from './observation/observe-managed-pipeline'

export function buildPipelineCoordinatorInstructions(args: {
  automationPrompt: string
  runId: string
  pipeline: AutomationPipeline
  defaults: PipelineExecutionDefaults
  overrides?: PipelineNodeOverrides
  githubIssue: boolean
  eventContext: string
}): string {
  const { automationPrompt, runId, pipeline, defaults, overrides, githubIssue, eventContext } = args
  const hasRuntimeSteps = pipeline.nodes.some(runtimePipelineNode)
  const hasManualGitHubGates = pipeline.nodes.some((n) => n.githubGate && !n.githubGate.automatic)
  const hasShiftLeft = pipeline.nodes.some((n) => n.alignOnHighRisk)
  const defaultFlags = formatPipelineWorkerStartFlags(defaults).join(' ')
  const customNodeSummaries = pipeline.nodes
    .filter((node) => !runtimePipelineNode(node))
    .flatMap((node) => {
      const hasCustom =
        node.agent !== undefined ||
        node.model !== undefined ||
        node.effort !== undefined ||
        overrides?.[node.id] !== undefined
      if (!hasCustom) {
        return []
      }
      const resolved = resolvePipelineNodeExecution(defaults, node, overrides?.[node.id])
      return resolved ? [`${node.id}: ${formatPipelineNodeExecution(resolved)}`] : []
    })
  return [
    automationPrompt,
    `You coordinate workflow ${runId}. Each visit gets a new Task and worker chat. Use the orchestration skill and honor the user's latest instructions in this chat, including requests to pause, redirect, or change a node's agent, model, or effort. The graph snapshot, resolved node configs (resolvedNodes), active overrides, and all visits are in mio orchestration task-list --run ${runId} --graph --brief --full --json.`,
    `Start ready visits using each visit's resolved execution from task-list --graph: mio orchestration worker-start --run ${runId} --task <taskId> --agent <execution.agent> [--model <execution.model> [--effort <execution.effort>]] --worktree current --keep-open (omit --effort whenever no model is set; default flags: ${defaultFlags}; use the user's requested workspace). Use these existing Tasks. End your turn after dispatch and resume on worker mail.`,
    `To change a node's agent, model, or effort mid-run (for ready, upcoming, looped, or retried visits, including when the user asks in chat), run mio orchestration pipeline-override --run ${runId} --node <nodeId> [--agent <agent|default>] [--model <id|none>] [--effort <level|none>] [--clear] before dispatching the visit, then read task-list --graph again.`,
    customNodeSummaries.length > 0
      ? `Initial per-node worker execution overrides: ${customNodeSummaries.join('; ')}. Always check task-list --graph for the latest resolved execution.`
      : undefined,
    `After a completed visit, read its report and outgoing edges. For matching edges run mio orchestration task-route --run ${runId} --id <completedTaskId> --next <targetNodeId[,targetNodeId...]> --reason "<evidence for the route>" once. A back edge starts a fresh round. Use --finish to end that branch early or --hold "<question>" to wait for a user's decision before routing. A leaf ends automatically. Read ready Tasks again after routing. Report a failure or step limit and summarize when finished.`,
    hasRuntimeSteps
      ? 'Mio executes testGate and automatic githubGate visits and routes them from recorded evidence. Leave those visits to Mio and start only agent visits.'
      : undefined,
    hasShiftLeft ? COORDINATOR_SHIFT_LEFT_ALIGNMENT_RULE : undefined,
    pipeline.nodes.some((n) => n.join === 'all') ? COORDINATOR_PARALLEL_OWNERSHIP_RULE : undefined,
    githubIssue && hasManualGitHubGates
      ? 'On a node with githubGate, use mio orchestration task-route --verify-github --run <runId> --id <taskId>. On the first checks visit include --pr <number> from the worker report. Mio routes from verified GitHub results. If the gate is waiting, verify again after the checks or user action. Leave merging to the user.'
      : undefined,
    eventContext
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function pipelineDispatcher(
  sessions: BotAutomationSessions,
  database: () => OrchestrationDb
): AutomationBotLauncher {
  return async ({ automation, run, target }) => {
    const { pipeline } = automation
    const runId = run.orchestrationRunId
    if (!pipeline || !runId) {
      throw new Error('Missing pipeline definition or run identity.')
    }
    const hasGitHubGates = pipeline.nodes.some((node) => node.githubGate)
    const hasRuntimeSteps = pipeline.nodes.some(runtimePipelineNode)
    const githubIssue =
      run.manualGitHubIssue ??
      (hasGitHubGates && run.event?.source === 'github'
        ? githubWorkflowIssueFromUrl(run.event.url)
        : null)
    if (hasGitHubGates && !githubIssue) {
      throw new Error('GitHub workflow gates require a GitHub issue event.')
    }
    const defaults = pipelineExecutionDefaultsFromBot(target.bot)
    const overrides = run.pipelineNodeOverrides
    const sessionId = createMioSessionId(randomUUID)
    const asker = run.event ? automationEventAsker(run.event, target.bot.members) : null
    const eventContext = run.manualGitHubIssue
      ? `The user selected GitHub issue ${githubWorkflowIssueUrl(run.manualGitHubIssue)} for this run.`
      : (automation.once?.by !== undefined && run.trigger === 'scheduled'
          ? automationDeadlinePrompt('', automation.once.by, Boolean(automation.on?.length))
          : automationRunPrompt('', run.event, asker)
        ).trimStart()
    const intentEntries = !target.connectionId
      ? await readWorkspaceIntentLedger(target.cwd).catch(() => [])
      : []
    const intentContext = formatIntentLedgerPromptSection(
      selectRelevantIntentEntries(intentEntries, { objective: automation.prompt })
    )
    const combinedContext = [eventContext, intentContext].filter(Boolean).join('\n\n')
    const instructions = buildPipelineCoordinatorInstructions({
      automationPrompt: automation.prompt,
      runId,
      pipeline,
      defaults,
      overrides,
      githubIssue: Boolean(githubIssue),
      eventContext: combinedContext
    })
    const automationRun = captureAutomationRunMessage(automation, run, instructions, asker)
    const send = await sessions.startConversation(target.bot, {
      sessionId,
      title: `${run.title} · Coordinator`,
      text: instructions,
      run: {
        messageId: automationRunOperationId(run, 'run-message'),
        memorySource: automationRunMemoryLabel(automation.name, run.event),
        triggeredBy: run.triggeredBy,
        automationRun
      },
      actsFor: {
        actsFor: [...OWNER_ACTS_FOR],
        ...(run.triggeredBy ? { triggeredBy: run.triggeredBy } : {})
      },
      beforeFirstMessage: () =>
        createPipelineTasks(
          database(),
          runId,
          sessionId,
          automation.prompt,
          pipeline,
          eventContext,
          githubIssue ?? undefined,
          hasRuntimeSteps
            ? { cwd: target.cwd, connectionId: target.connectionId ?? undefined }
            : undefined,
          defaults,
          overrides
        )
    })
    return {
      workspaceId: target.workspaceId,
      workspaceDisplayName: target.bot.name,
      terminalSessionId: null,
      sessionKind: 'chat',
      chatSessionId: send.sessionId
    }
  }
}

export function pipelineOutcome(
  db: OrchestrationDb,
  runId: string,
  state = readPipelineExecution(db, runId)
): AutomationRunCompletionObservation | null {
  const visits = state && new Set(state.visits.map((visit) => visit.taskId))
  const tasks = db.listTasks({ runId }).filter((task) => !visits || visits.has(task.id))
  if (state && tasks.length !== state.visits.length) {
    return {
      status: 'dispatch_failed',
      error: 'A workflow visit is missing. Open the coordinator chat to review.'
    }
  }
  if (state?.stopped) {
    return tasks.some((task) => task.status === 'dispatched')
      ? null
      : { status: 'dispatch_failed', error: state.stopped }
  }
  if (!tasks.length) {
    return { status: 'dispatch_failed', error: 'The pipeline task graph is missing.' }
  }
  const failed = tasks.filter((task) => {
    if (task.status !== 'failed') {
      return false
    }
    const visit = state?.visits.find((item) => item.taskId === task.id)
    return !state || !visit || pipelineWorkerFailureStops(state, visit)
  })
  if (failed.length && !tasks.some((task) => task.status === 'dispatched')) {
    return {
      status: 'dispatch_failed',
      error: `${failed
        .map((task) => task.task_title ?? task.id)
        .join(', ')} failed. Open the coordinator chat to review.`
    }
  }
  const redirected = new Set(
    state?.visits
      .filter((visit) => visit.next && visit.routeEvidence?.reason === 'worker-failed')
      .map((visit) => visit.taskId)
  )
  if (!tasks.every((task) => task.status === 'completed' || redirected.has(task.id))) {
    return null
  }
  if (
    state?.visits.some(
      (visit) => !visit.next && state.graph.edges.some((edge) => edge.from === visit.nodeId)
    )
  ) {
    return null
  }
  const output = createAutomationOutputSnapshotBuffer()
  for (const task of tasks) {
    output.append(`${task.task_title ?? task.id}: ${task.result ?? task.status}\n`)
  }
  return { status: 'completed', outputSnapshot: output.snapshot() }
}

/** Reattach to the saved graph after restart. Read after the transaction that emitted the change. */
export async function observePipeline(
  db: OrchestrationDb,
  runId: string,
  signal: AbortSignal,
  onAdvance: () => Promise<void> = async () => {},
  onSummaryChange?: () => void,
  runtime?: ProjectWorkflowRuntime
): Promise<AutomationRunCompletionObservation> {
  signal.throwIfAborted()
  let dirty = false
  let lastSummary: string | undefined
  const { promise, resolve, reject } = Promise.withResolvers<AutomationRunCompletionObservation>()
  const read = () => {
    dirty = false
    if (signal.aborted) {
      return
    }
    try {
      const state = readPipelineExecution(db, runId)
      if (state && onSummaryChange) {
        const summary = JSON.stringify(summarizePipelineRun(state, 'dispatched'))
        if (lastSummary !== undefined && lastSummary !== summary) {
          onSummaryChange()
        }
        lastSummary = summary
      }
      const outcome = pipelineOutcome(db, runId, state)
      if (outcome) {
        resolve(outcome)
      }
    } catch (error) {
      reject(error)
    }
  }
  const stop = db.crewChanges.subscribe((change) => {
    if (onSummaryChange && change.has('traffic') && change.trafficAddresses?.has(`run:${runId}`)) {
      onSummaryChange()
    }
    if (!dirty && change.has('topology')) {
      dirty = true
      queueMicrotask(read)
    }
  })
  const stopManaged = observeManagedPipeline({
    db,
    runId,
    signal,
    onAdvance,
    onError: reject,
    runtime
  })
  const abort = () => reject(new Error('Pipeline observation stopped.'))
  const removeClose = db.onClose(abort)
  signal.addEventListener('abort', abort, { once: true })
  try {
    read()
    return await promise
  } finally {
    stopManaged()
    stop()
    removeClose()
    signal.removeEventListener('abort', abort)
  }
}
