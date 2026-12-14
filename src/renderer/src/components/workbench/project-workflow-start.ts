import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import type { AutomationRun } from '../../../../shared/automations/history/automation-run'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { HarnessPolicy } from '../../../../shared/harness/harness-policy'
import type { WorkflowAgentSelection } from './workflow-agent-turn'
import { compileWorkflowPipeline } from './workflow-pipeline'
import type { WorkflowNodeDef, WorkflowPreset } from './workflow-presets'

export function projectWorkflowInput({
  workspaceId,
  preset,
  prompt,
  selection,
  harnessPolicy,
  labelOf,
  nameOf,
  detectedVerifyCommand
}: {
  workspaceId: string
  preset: WorkflowPreset
  prompt: string
  selection: WorkflowAgentSelection
  harnessPolicy: HarnessPolicy
  labelOf: (node: WorkflowNodeDef) => string
  nameOf: (preset: WorkflowPreset) => string
  detectedVerifyCommand?: string | null
}) {
  return {
    workspace: `id:${workspaceId}`,
    name: nameOf(preset),
    prompt,
    agentId: selection.agent,
    ...(selection.draft?.agent === selection.agent
      ? { launchSetupPatch: { choices: selection.draft.choices } }
      : {}),
    pipeline: compileWorkflowPipeline(
      preset,
      harnessPolicy,
      selection,
      labelOf,
      detectedVerifyCommand
    )
  }
}

export async function startProjectWorkflow(
  host: ExecutionHostId,
  input: ReturnType<typeof projectWorkflowInput>,
  id: string,
  expectedEnvironmentPairingRevision?: number
) {
  const target = ipcOrRuntimeTargetForHostId(host)
  if (!target) {
    throw new Error('The workflow workspace host is unavailable.')
  }
  const { run } = await callRuntimeRpc<{ run: AutomationRun }>(
    target,
    'automation.startProjectWorkflow',
    { ...input, requestId: id },
    { timeoutMs: 60_000, expectedEnvironmentPairingRevision }
  )
  return run
}
