import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { translate } from '@/i18n/i18n'
import { loadEffectiveHarnessPolicy } from '../../../workbench/harness-policy-io'
import {
  projectWorkflowInput,
  startProjectWorkflow
} from '../../../workbench/project-workflow-start'
import { resolveNodeLabel, resolvePresetLabel } from '../../../workbench/workflow-presets'
import {
  useWorkflowSelectionStore,
  workflowCatalogKey
} from '../../../workbench/workflow-selection-store'
import { loadRepoYamlWorkflows } from '../../../workbench/workflow-yaml'
import { chatWorkflowReader } from './native-chat-workflow-reader'
import type { WorkflowWorkspace } from './native-chat-workflow-workspace'

export async function submitChatWorkflow(
  owner: WorkflowWorkspace,
  workflowId: string,
  requestId: string,
  prompt: string,
  agent: AgentType
) {
  const reader = chatWorkflowReader(owner)
  const saved = useWorkflowSelectionStore.getState()
  const candidates = await loadRepoYamlWorkflows(owner.path, undefined, reader)
  const base = candidates.find((p) => p.id === workflowId)
  if (!base || !isTuiAgent(agent)) {
    throw new Error(
      translate(
        'components.native-chat.workflow.unavailable',
        'This workflow or agent is unavailable in this workspace.'
      )
    )
  }
  const overrides = saved.overrides[workflowCatalogKey(owner.host, owner.path)]?.[base.id]
  const loadedHarness = await loadEffectiveHarnessPolicy(owner.path, undefined, reader)
  const input = projectWorkflowInput({
    workspaceId: owner.workspaceId,
    preset: overrides && !base.filePath ? { ...base, nodes: overrides } : base,
    harnessPolicy: loadedHarness.policy,
    detectedVerifyCommand: loadedHarness.profile.verifyCommand,
    selection: { agent },
    prompt,
    labelOf: (n) => resolveNodeLabel(n, translate),
    nameOf: (p) => resolvePresetLabel(p, translate)
  })
  return startProjectWorkflow(owner.host, input, requestId, owner.pairingRevision)
}
