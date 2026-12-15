import {
  checkToolCommandAllowed,
  evaluateCompletionGate,
  validateCommitMessage
} from '../../../shared/harness/harness-policy'
import type { PipelineExecution } from '../../../shared/automations/automation-pipeline'
import type {
  PipelineTestEvidence,
  PipelineTestGate
} from '../../../shared/automations/pipeline-runtime'
import { didAutomationPrecheckPass } from '../../../shared/automations/launch/automation-precheck'
import { cleanGeneratedCommitMessage } from '../../../shared/source-control/ai/generation/commit-message-agent-output'
import { classifyChangedPathsRisk } from '../../../shared/automations/change-risk-classification'
import { extractCommitIntentEntry } from '../../../shared/intent-ledger/intent-ledger'
import { errorMessage } from '../../../shared/errors/error-message'
import { recordWorkspaceIntentEntry } from '../../intent-ledger/intent-ledger-store'
import { resolvePipelineAuthor, resolvePipelineTraceKey } from '../../observability/trace-capture'
import { runtimeFileSshTargetId } from '../../runtime/files/file-target'
import { runOpenCodeReview } from '../../github/review/open-code-review-runner'
import { failedPrecheckResult } from '../dispatch/precheck-runner'
import { runWorkflowCommand } from '../dispatch/workflow-command-shell'
import { executePipelineTest, pipelineTestReport } from './pipeline-test-execution'
import { readWorkflowCommitEvidence, stampWorkflowCommit } from './workflow-commit-evidence'

import { resolveWorkflowGit, type ProjectWorkflowRuntime } from './workflow-git-target'

function successfulResult(
  test: PipelineTestGate,
  startedAt: number,
  output: string
): PipelineTestEvidence {
  return {
    ...failedPrecheckResult(test, startedAt, ''),
    exitCode: 0,
    error: null,
    stdout: output.slice(-4000)
  }
}

export async function executeProjectWorkflowGate(
  gate: Exclude<Extract<PipelineTestGate, { workingTree: true }>, { regression: unknown }>,
  graph: PipelineExecution['graph'],
  parentReport: string | null | undefined,
  visit: { runId: string; taskId: string },
  signal: AbortSignal,
  runtime?: ProjectWorkflowRuntime
): Promise<PipelineTestEvidence> {
  const startedAt = Date.now()
  const destination = graph.runtimeTarget
  if (!destination) {
    return failedPrecheckResult(gate, startedAt, 'No checkout was recorded for this workflow.')
  }
  try {
    const target =
      runtime && destination.workspaceId
        ? await runtime.resolveRuntimeFileTarget(`id:${destination.workspaceId}`)
        : undefined
    if (
      target &&
      (target.worktree.path !== destination.cwd ||
        runtimeFileSshTargetId(target) !== destination.connectionId)
    ) {
      throw new Error('The workflow workspace moved. Choose a workspace and start another run.')
    }
    if (!gate.operation) {
      const allowed =
        graph.harnessPolicy && checkToolCommandAllowed(gate.command, graph.harnessPolicy)
      if (allowed && !allowed.allowed) {
        throw new Error(allowed.reason)
      }
      const result = await executePipelineTest(gate, destination, signal)
      if (allowed?.severity === 'warn') {
        result.stderr = [allowed.reason, result.stderr].filter(Boolean).join('\n')
      }
      return result
    }
    if (gate.operation === 'review') {
      if (destination.connectionId) {
        throw new Error('Run the review on the host that owns the workspace.')
      }
      const authorNode = graph.nodes.find((node) => !node.testGate && !node.githubGate)
      const authorAgent =
        authorNode?.workerLaunch?.agent ?? authorNode?.agent ?? graph.defaults?.agent
      const authorModel =
        authorNode?.workerLaunch?.model ?? authorNode?.model ?? graph.defaults?.model
      const review = await runOpenCodeReview({
        workdir: destination.cwd,
        authorAgent,
        authorModel,
        signal,
        timeoutMs: gate.timeoutSeconds * 1000
      })
      return review.verdict === 'pass'
        ? {
            ...successfulResult(gate, startedAt, review.report),
            ...(review.summary ? { reviewSummary: review.summary } : {})
          }
        : {
            ...failedPrecheckResult(
              gate,
              startedAt,
              review.verdict === 'needs_changes'
                ? 'The review requests changes.'
                : 'The review did not produce a conclusive verdict.'
            ),
            stdout: review.report.slice(-4000),
            ...(review.summary ? { reviewSummary: review.summary } : {})
          }
    }
    if (!runtime || !target || !graph.harnessPolicy) {
      throw new Error('The workflow Git target or harness policy is unavailable.')
    }
    const git = await resolveWorkflowGit(runtime, target)
    const before = await git.status()
    if (before.readError) {
      throw new Error(before.readError)
    }
    const policy = graph.harnessPolicy
    if (gate.operation === 'completion') {
      const completion = evaluateCompletionGate(before.entries.length > 0, policy)
      return completion.allowed
        ? successfulResult(gate, startedAt, completion.reason ?? 'Workspace checks complete.')
        : failedPrecheckResult(
            gate,
            startedAt,
            completion.reason ?? 'The workspace has uncommitted changes.'
          )
    }
    if (!before.entries.length || before.entries.some((entry) => entry.conflictKind)) {
      throw new Error(
        before.entries.length ? 'Resolve Git conflicts before committing.' : 'No changes to commit.'
      )
    }
    const report = parentReport ?? ''
    const fenced = /^```(?:gitcommit|text)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/m.exec(report)
    const message = cleanGeneratedCommitMessage(fenced?.[1] ?? report)
    if (!message) {
      throw new Error('The commit message is empty.')
    }
    const format = validateCommitMessage(message, policy)
    if (!format.allowed) {
      throw new Error(format.reason)
    }
    const warnings = format.severity === 'warn' && format.reason ? [format.reason] : []
    const preCommit = policy.rules.preCommitGate
    if (preCommit.mode !== 'off') {
      const target = destination.connectionId
        ? { type: 'ssh' as const, cwd: destination.cwd, connectionId: destination.connectionId }
        : { type: 'local' as const, cwd: destination.cwd }
      for (const command of preCommit.commands) {
        const allowed = checkToolCommandAllowed(command, policy)
        if (!allowed.allowed) {
          throw new Error(allowed.reason)
        }
        const result = await runWorkflowCommand(
          { command, timeoutSeconds: gate.timeoutSeconds },
          target,
          signal,
          gate.shell
        )
        if (!didAutomationPrecheckPass(result)) {
          if (preCommit.mode === 'block') {
            return result
          }
          warnings.push(pipelineTestReport(result))
        }
      }
    }
    signal.throwIfAborted()
    await git.stage()
    signal.throwIfAborted()
    const stamped = stampWorkflowCommit(message, visit.runId, visit.taskId)
    const commit = await git.commit(stamped.message)
    if (!commit.success) {
      throw new Error(commit.error ?? 'Git commit failed.')
    }
    const evidence = await readWorkflowCommitEvidence(destination, stamped.receipt, signal)
    if (!evidence.commitSha) {
      warnings.push('Git committed the changes, but Mio could not match the commit receipt.')
    }
    const commitRisk = evidence.commitPaths
      ? classifyChangedPathsRisk(evidence.commitPaths)
      : undefined
    if (!destination.connectionId) {
      const author = resolvePipelineAuthor(graph)
      const intentEntry = extractCommitIntentEntry({
        message,
        paths: evidence.commitPaths,
        runId: visit.runId,
        commitSha: evidence.commitSha,
        issueKey: resolvePipelineTraceKey(visit.runId, graph.githubIssue),
        agent: author.agent,
        model: author.model
      })
      if (intentEntry) {
        // Best-effort local ledger capture never blocks or dirties the committed checkout.
        void recordWorkspaceIntentEntry(destination.cwd, intentEntry).catch(() => {})
      }
    }
    return {
      ...successfulResult(
        gate,
        startedAt,
        [evidence.commitSha, message.split('\n')[0], ...warnings].filter(Boolean).join('\n')
      ),
      ...evidence,
      commitMessage: message,
      ...(commitRisk ? { commitRisk } : {})
    }
  } catch (error) {
    signal.throwIfAborted()
    return failedPrecheckResult(gate, startedAt, errorMessage(error))
  }
}
