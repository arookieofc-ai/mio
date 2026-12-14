import { resolveWorkflowGit } from '../observation/workflow-git-target'
import { randomUUID } from 'node:crypto'
import { createMioSessionId } from '../../../shared/agent-session/identity/mio-session-address'
import { structuredAgentSessionSendBody } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { runtimePipelineNode } from '../../../shared/automations/pipeline-runtime'
import { automationCanonicalLaunchSetup } from '../../../shared/automations/launch/automation-canonical-launch-setup'
import { automationLaunchInputs } from '../../../shared/automations/launch/automation-launch-choices'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import { runtimeFileSshTargetId } from '../../runtime/files/file-target'
import { createPipelineTasks } from '../../runtime/orchestration/db/pipeline-writer/pipeline-writer-client'
import { rpcCallerOperationKey } from '../../runtime/rpc/callers/rpc-caller-identity'
import { createStructuredAgentSessionForWorktree } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import type {
  AutomationChatAgentLaunch,
  AutomationChatLaunchRequest
} from './automation-chat-agent-launch'
import {
  formatIntentLedgerPromptSection,
  selectRelevantIntentEntries
} from '../../../shared/intent-ledger/intent-ledger'
import { readWorkspaceIntentLedger } from '../../intent-ledger/intent-ledger-store'
import { pipelineCoordinatorPrompt } from './pipeline-coordinator-prompt'
import { AUTOMATION_AGENT_CALLER, automationRunOperationId } from './automation-run-operation'
import { selfSentRunReceipt } from '../observation/self-sent-run-restart-recovery'

export async function launchAutomationProjectPipeline(
  runtime: MioRuntimeService,
  { automation, run, target }: AutomationChatLaunchRequest
): Promise<AutomationChatAgentLaunch> {
  const { pipeline, workspaceId } = automation
  if (
    !run.orchestrationRunId ||
    !pipeline ||
    !workspaceId ||
    automation.workspaceMode !== 'existing'
  ) {
    throw new Error('A project workflow needs an existing workspace and a Run.')
  }
  const pipelineRunId = run.orchestrationRunId
  const worktree = `id:${workspaceId}`
  const workspace = await runtime.resolveRuntimeFileTarget(worktree)
  if (
    !('repo' in target) &&
    (workspace.worktree.path !== target.cwd || workspace.executionHostId !== target.hostId)
  ) {
    throw new Error('The folder workflow workspace moved before launch.')
  }
  const runtimeTarget = pipeline.nodes.some(runtimePipelineNode)
    ? {
        cwd: workspace.worktree.path,
        connectionId: runtimeFileSshTargetId(workspace),
        workspaceId: workspace.worktree.id
      }
    : undefined
  if (
    pipeline.nodes.some(
      ({ testGate }) => testGate && 'workingTree' in testGate && testGate.operation === 'commit'
    )
  ) {
    const status = await (await resolveWorkflowGit(runtime, workspace)).status()
    if (status.readError || status.entries.length) {
      throw new Error(status.readError ?? 'Start a commit workflow in a clean checkout.')
    }
  }
  const sessionId = createMioSessionId(randomUUID)
  const intentEntries = !runtimeFileSshTargetId(workspace)
    ? await readWorkspaceIntentLedger(workspace.worktree.path).catch(() => [])
    : []
  const intentContext = formatIntentLedgerPromptSection(
    selectRelevantIntentEntries(intentEntries, { objective: automation.prompt })
  )
  const instructions = pipelineCoordinatorPrompt({
    runId: pipelineRunId,
    objective: automation.prompt,
    agent: automation.agentId,
    pipeline,
    context: intentContext
  })
  const { chatSessionOptions } = automationLaunchInputs(
    automation.agentId,
    automationCanonicalLaunchSetup(automation)
  )
  const created = await createStructuredAgentSessionForWorktree({
    runtime,
    ensureHost: async () => {
      await runtime.ensureStructuredAgentSessionHost()
      const host = getStructuredAgentSessionHost()
      if (!host) {
        throw new Error('The host cannot start a workflow coordinator chat.')
      }
      return host
    },
    caller: { callerKey: rpcCallerOperationKey(AUTOMATION_AGENT_CALLER) },
    envelope: {
      sessionId,
      clientOperationId: automationRunOperationId(run, 'fresh-launch'),
      expectedRuntimeFence: null,
      payloadFingerprint: ''
    },
    worktree,
    agent: automation.agentId,
    ...(chatSessionOptions?.model ? { optionsMode: 'replace-model-selection' as const } : {}),
    ...(chatSessionOptions ? { options: chatSessionOptions } : {}),
    atRest: true,
    activate: false,
    firstMessage: {
      clientMessageId: automationRunOperationId(run, 'run-message'),
      body: structuredAgentSessionSendBody(instructions, [])
    },
    beforeFirstMessage: () =>
      createPipelineTasks(
        runtime.getOrchestrationDb(),
        pipelineRunId,
        sessionId,
        automation.prompt,
        pipeline,
        pipeline.nodes.some(
          ({ testGate }) =>
            testGate && 'regression' in testGate && testGate.regression === 'from-run'
        )
          ? automation.prompt
          : '',
        undefined,
        runtimeTarget
      )
  })
  const receipt = created.ok ? undefined : await selfSentRunReceipt(runtime, run)
  if (!created.ok && !receipt) {
    throw new Error(created.refusal.message ?? 'The workflow coordinator could not start.')
  }
  return {
    workspaceId: receipt?.workspaceId ?? workspace.worktree.id,
    workspaceDisplayName: workspace.worktree.displayName ?? null,
    chatSessionId: receipt?.sessionId ?? sessionId,
    sessionKind: 'chat',
    terminalHandle: null,
    terminalSessionId: null
  }
}
