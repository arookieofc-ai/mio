import type { PipelineExecution, PipelineVisit } from '../../shared/automations/automation-pipeline'
import type {
  GitHubWorkflowEvidence,
  GitHubWorkflowIssue
} from '../../shared/automations/github-workflow-gate'
import { didAutomationPrecheckPass } from '../../shared/automations/launch/automation-precheck'
import type { PipelineTestEvidence } from '../../shared/automations/pipeline-runtime'
import { formatPrKey, resolveTraceKeyFromContext } from '../../shared/observability/trace-identity'
import { extractFailedTestCases } from '../../shared/observability/trace-records'
import { getSharedTraceLedgerStore, type TraceLedgerStore } from './trace-ledger-store'

export { captureIntentLedgerDecision, captureWorktreeTraceLinks } from './trace-worktree-capture'

function safeStore(override?: TraceLedgerStore | null): TraceLedgerStore | null {
  return override === undefined ? getSharedTraceLedgerStore() : override
}

export function resolvePipelineTraceKey(
  runId: string,
  githubIssue?: GitHubWorkflowIssue | null
): string {
  return resolveTraceKeyFromContext({ githubIssue, runId }) ?? `run:${runId}`
}

export function resolvePipelineAuthor(graph: PipelineExecution['graph']): {
  agent?: string
  model?: string
} {
  const authorNode = graph.nodes.find((node) => !node.testGate && !node.githubGate)
  const agent = authorNode?.workerLaunch?.agent ?? authorNode?.agent ?? graph.defaults?.agent
  const model = authorNode?.workerLaunch?.model ?? authorNode?.model ?? graph.defaults?.model
  return {
    ...(agent ? { agent } : {}),
    ...(model ? { model } : {})
  }
}

export function capturePipelineRunCreated(
  input: {
    runId: string
    sessionId: string
    objective: string
    githubIssue?: GitHubWorkflowIssue
    worktreePath?: string
    agent?: string
    model?: string
    effort?: string
  },
  storeOverride?: TraceLedgerStore | null
): void {
  const store = safeStore(storeOverride)
  if (!store) {
    return
  }
  try {
    const traceKey = resolvePipelineTraceKey(input.runId, input.githubIssue)
    store.recordEvent({
      traceKey,
      runId: input.runId,
      sessionId: input.sessionId,
      agent: input.agent,
      model: input.model,
      kind: 'session.linked',
      summary: `Workflow run started: ${input.objective.slice(0, 140)}`,
      payload: {
        objective: input.objective.slice(0, 400),
        ...(input.effort ? { effort: input.effort } : {}),
        ...(input.worktreePath ? { worktreePath: input.worktreePath } : {})
      },
      traceMeta: {
        title: input.objective.slice(0, 160),
        repoSlug: input.githubIssue?.repository,
        worktreePath: input.worktreePath
      }
    })
  } catch {
    // Best-effort observability capture must never disrupt workflow execution.
  }
}

export function capturePipelineTestOutcome(
  input: {
    runId: string
    state: PipelineExecution
    visit: PipelineVisit
    test: PipelineTestEvidence
  },
  storeOverride?: TraceLedgerStore | null
): void {
  const store = safeStore(storeOverride)
  if (!store) {
    return
  }
  try {
    const traceKey = resolvePipelineTraceKey(input.runId, input.state.graph.githubIssue)
    const author = resolvePipelineAuthor(input.state.graph)
    const worktreePath = input.state.graph.runtimeTarget?.cwd
    const boundPr = input.state.visits.find((entry) => entry.github)?.github
    const prKey =
      boundPr && input.state.graph.githubIssue
        ? formatPrKey('gh', boundPr.number, input.state.graph.githubIssue.repository)
        : undefined
    if (input.test.reviewSummary) {
      const review = input.test.reviewSummary
      const categories = [
        ...new Set(review.findings.map((finding) => finding.category.trim()).filter(Boolean))
      ]
      store.recordEvent({
        traceKey,
        prKey,
        runId: input.runId,
        taskId: input.visit.taskId,
        agent: author.agent,
        model: author.model,
        kind: 'review.completed',
        summary: `Code review ${review.verdict} (${review.findings.length} findings)`,
        payload: {
          verdict: review.verdict,
          reviewerEngine: review.engine,
          reviewerModel: review.model,
          heterogeneous: review.heterogeneous,
          riskLevel: review.riskLevel,
          findingCount: review.findings.length,
          categories,
          nodeId: input.visit.nodeId,
          round: input.visit.round
        },
        traceMeta: {
          repoSlug: input.state.graph.githubIssue?.repository,
          worktreePath
        }
      })
      return
    }
    const passed = didAutomationPrecheckPass(input.test)
    const combinedOutput = `${input.test.stderr ?? ''}\n${input.test.stdout ?? ''}`
    const failedCases = passed ? [] : extractFailedTestCases(combinedOutput)
    const errorSummary =
      input.test.error?.trim() ||
      (!passed ? combinedOutput.trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 300) : '')
    const isTestCommand = /\b(test|vitest|jest|pytest|mocha|ava|cargo test|go test)\b/i.test(
      input.test.command
    )
    store.recordEvent({
      traceKey,
      prKey,
      runId: input.runId,
      taskId: input.visit.taskId,
      agent: input.visit.execution?.agent ?? author.agent,
      model: input.visit.execution?.model ?? author.model,
      kind: isTestCommand ? 'test.run' : 'command.run',
      summary: `${passed ? 'PASS' : 'FAIL'} (${input.test.durationMs}ms): ${input.test.command.slice(0, 140)}`,
      payload: {
        command: input.test.command,
        passed,
        exitCode: input.test.exitCode ?? null,
        durationMs: input.test.durationMs,
        timedOut: input.test.timedOut === true,
        round: input.visit.round,
        nodeId: input.visit.nodeId,
        ...(errorSummary ? { errorSummary: errorSummary.slice(0, 300) } : {}),
        ...(failedCases.length > 0 ? { failedCases } : {})
      },
      traceMeta: {
        repoSlug: input.state.graph.githubIssue?.repository,
        worktreePath
      }
    })
  } catch {
    // Best-effort capture never breaks managed pipeline routing.
  }
}

export function capturePipelineGitHubPrLink(
  input: {
    runId: string
    githubIssue?: GitHubWorkflowIssue
    evidence: GitHubWorkflowEvidence
  },
  storeOverride?: TraceLedgerStore | null
): void {
  const store = safeStore(storeOverride)
  if (!store) {
    return
  }
  try {
    const repoSlug = input.githubIssue?.repository
    const traceKey = resolvePipelineTraceKey(input.runId, input.githubIssue)
    const prKey = formatPrKey('gh', input.evidence.number, repoSlug)
    store.linkPullRequest({
      prKey,
      traceKey,
      prNumber: input.evidence.number,
      provider: 'gh',
      repoSlug,
      url: input.evidence.url,
      headSha: input.evidence.headSha,
      mergeCommitSha:
        input.evidence.kind === 'merge' && input.evidence.state === 'merged'
          ? input.evidence.mergeSha
          : undefined,
      state: input.evidence.state,
      at: input.evidence.observedAt
    })
  } catch {
    // Best-effort capture never breaks GitHub gate evaluation.
  }
}

export function capturePipelineHoldEvent(
  input: {
    runId: string
    taskId: string
    nodeId?: string
    githubIssue?: GitHubWorkflowIssue
    worktreePath?: string
    kind: 'hold.opened' | 'hold.resolved'
    question: string
    answer?: string
  },
  storeOverride?: TraceLedgerStore | null
): void {
  const store = safeStore(storeOverride)
  if (!store) {
    return
  }
  try {
    const traceKey = resolvePipelineTraceKey(input.runId, input.githubIssue)
    store.recordEvent({
      traceKey,
      runId: input.runId,
      taskId: input.taskId,
      kind: input.kind,
      summary:
        input.kind === 'hold.resolved'
          ? `Hold resolved: ${(input.answer ?? input.question).slice(0, 140)}`
          : `Hold opened: ${input.question.slice(0, 140)}`,
      payload: {
        question: input.question.slice(0, 500),
        ...(input.answer ? { answer: input.answer.slice(0, 500) } : {}),
        ...(input.nodeId ? { nodeId: input.nodeId } : {})
      },
      traceMeta: {
        repoSlug: input.githubIssue?.repository,
        worktreePath: input.worktreePath
      }
    })
  } catch {
    // Best-effort capture never interrupts hold resolution.
  }
}
