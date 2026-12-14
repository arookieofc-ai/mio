import { ANALYZE_SHIFT_LEFT_PROMPT_GUIDANCE } from '../../../../shared/automations/shift-left-alignment'
import { cleanGeneratedCommitMessage } from '../../../../shared/source-control/ai/generation/commit-message-agent-output'
import {
  checkToolCommandAllowed,
  validateCommitMessage,
  type HarnessPolicy
} from '../../../../shared/harness/harness-policy'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeGitContext } from '@/runtime/source-control/git/runtime-git-client-context'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import { commitRuntimeGit } from '@/runtime/source-control/git/runtime-git-sync-client'
import { stageRuntimeGitWorktreeScope } from '@/runtime/source-control/git/runtime-git-working-tree-client'
import { isTauriWorkflowCommandHost } from '@/web/tauri-runtime-startup'
import { runLocalWorkflowCommand } from '@/web/tauri-native-workflow-command'
import { runCommitNodeHarnessCheck } from './harness-policy-io'
import { runWorkflowAgentTurn, type WorkflowAgentSelection } from './workflow-agent-turn'
import type { WorkflowNodeDef } from './workflow-presets'
import type { FailedWorkflowCheck, WorkflowStepResult } from './workflow-steps'

function commitMessageFromReply(reply: string): string {
  const block = /^```(?:gitcommit|text)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/m.exec(reply)
  return cleanGeneratedCommitMessage(block?.[1] ?? reply)
}

export type WorkflowHandoff = { analysis?: string; commitMessage?: string }

export async function readWorkflowGitStatus(workspace: RuntimeGitContext) {
  const status = await getRuntimeGitStatus(workspace)
  if (status.readError) {
    throw new Error(status.readError)
  }
  return status
}

export async function executeWorkflowNode({
  node,
  workspace,
  requirement,
  handoff,
  selection,
  harnessPolicy,
  failure,
  signal,
  isolatedGit
}: {
  node: WorkflowNodeDef
  workspace: RuntimeGitContext
  requirement: string
  handoff: WorkflowHandoff
  selection: WorkflowAgentSelection
  harnessPolicy?: HarnessPolicy
  failure?: FailedWorkflowCheck
  signal: AbortSignal
  isolatedGit: boolean
}): Promise<WorkflowStepResult> {
  const { target, worktreePath: workdir } = workspace
  const instruction = node.instruction?.trim() || node.defaultDescription
  const runAgent = (task: string) =>
    runWorkflowAgentTurn(
      workspace,
      selection,
      node,
      [`Requirement:\n${requirement}`, `Workflow step:\n${instruction}`, task].join('\n\n'),
      signal
    )

  const runCommand = async (command: string) => {
    signal.throwIfAborted()
    if (
      !isTauriWorkflowCommandHost(
        target.kind === 'environment' ? target.environmentId : undefined
      ) ||
      workspace.connectionId
    ) {
      throw new Error('This workflow shell command requires a local desktop workspace.')
    }
    const guard = harnessPolicy && checkToolCommandAllowed(command, harnessPolicy)
    if (guard && !guard.allowed) {
      throw new Error(guard.reason)
    }
    const result = await runLocalWorkflowCommand({ workdir, command, shell: node.shell })
    if (guard?.severity === 'warn') {
      result.output = `${guard.reason}\n${result.output}`
    }
    return result
  }

  switch (node.kind) {
    case 'analyze':
      handoff.analysis = await runAgent(ANALYZE_SHIFT_LEFT_PROMPT_GUIDANCE)
      return { ok: true, output: handoff.analysis }
    case 'implement': {
      const task = [
        'Make the required changes in this workspace. Leave the changes uncommitted for the workflow to verify. Write the Git commit message for all pending changes, including new files, in a single gitcommit code block. Use a short subject and a body explaining why.',
        harnessPolicy && `Commit format: ${JSON.stringify(harnessPolicy.rules.commitFormat)}`,
        handoff.analysis && `Analysis:\n${handoff.analysis}`,
        failure &&
          `Fix the cause of this failed check. Preserve the check and its assertions. The workflow reruns this command after you finish. Leave that run to the workflow.\nCommand: ${failure.command}\nOutput:\n${failure.output}`
      ]
        .filter(Boolean)
        .join('\n\n')
      const output = await runAgent(task)
      if (isolatedGit && !failure && !(await readWorkflowGitStatus(workspace)).entries.length) {
        return {
          ok: false,
          output: `The agent finished without leaving changes to verify.\n${output}`
        }
      }
      handoff.commitMessage = commitMessageFromReply(output)
      return { ok: true, output }
    }
    case 'cli':
    case 'verify': {
      const command = node.instruction?.trim()
      if (node.kind === 'cli') {
        handoff.commitMessage = undefined
      }
      if (node.kind === 'cli' && !command) {
        return { ok: false, output: 'CLI 节点未配置要执行的命令。' }
      }
      if (!command && workspace.connectionId) {
        throw new Error('The check must run on the host that owns this workspace.')
      }
      const result = command
        ? await runCommand(command)
        : await callRuntimeRpc<{ passed: boolean; output: string }>(
            target,
            'pipeline.gate.checkChanged',
            { workdir },
            { timeoutMs: 610_000, signal }
          )
      const output = result.output || (result.passed ? 'Checks passed.' : 'Command failed.')
      return result.passed
        ? { ok: true, output }
        : { ok: false, output, ...(node.kind === 'verify' ? { checkFailed: true } : {}) }
    }
    case 'accept': {
      if (workspace.connectionId) {
        throw new Error('The review must run on the host that owns this workspace.')
      }
      const res = await callRuntimeRpc<{
        verdict: 'pass' | 'needs_changes' | 'inconclusive'
        report: string
      }>(target, 'pipeline.review.run', { workdir }, { timeoutMs: 310_000, signal })
      return {
        ok: res.verdict === 'pass',
        output: res.report || (res.verdict === 'pass' ? 'Accepted.' : 'Needs changes.')
      }
    }
    case 'commit': {
      const before = await readWorkflowGitStatus(workspace)
      if (!before.entries.length || before.entries.some((entry) => entry.conflictKind)) {
        return {
          ok: false,
          output: before.entries.length
            ? 'Resolve Git conflicts before committing.'
            : 'No changes to commit.'
        }
      }
      const proposed = handoff.commitMessage
      const useProposed =
        proposed &&
        !node.instruction &&
        !node.agent &&
        !node.model &&
        (!harnessPolicy || validateCommitMessage(proposed, harnessPolicy).allowed)
      const message = useProposed
        ? proposed
        : commitMessageFromReply(
            await runAgent(
              [
                'Read the changes (including untracked files) and return the Git commit message in a single gitcommit code block. Leave all files and Git state untouched.',
                harnessPolicy &&
                  `Commit format: ${JSON.stringify(harnessPolicy.rules.commitFormat)}`
              ]
                .filter(Boolean)
                .join('\n')
            )
          )
      if (!message) {
        return { ok: false, output: 'The agent returned an empty commit message.' }
      }
      const check =
        harnessPolicy && (await runCommitNodeHarnessCheck(message, harnessPolicy, runCommand))
      if (check && !check.ok) {
        return { ok: false, output: check.error || 'Pre-commit checks failed.' }
      }
      signal.throwIfAborted()
      await stageRuntimeGitWorktreeScope(workspace, 'all')
      signal.throwIfAborted()
      const result = await commitRuntimeGit(workspace, message, 900_000)
      if (!result.success) {
        return { ok: false, output: result.error || 'Git commit failed.' }
      }
      handoff.commitMessage = undefined
      // Git already acknowledged the write. A status refresh failure must not invite another commit.
      const after = await readWorkflowGitStatus(workspace).catch(() => undefined)
      const head = after?.head && after.head !== before.head ? after.head : undefined
      const subject = message.split('\n')[0]
      return {
        ok: true,
        commit: { oid: head, subject },
        output: [head ? `${head} ${subject}` : subject, ...(check?.warnings ?? [])].join('\n')
      }
    }
  }
}
