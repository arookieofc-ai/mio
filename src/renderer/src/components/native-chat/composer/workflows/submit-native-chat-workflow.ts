import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { translate } from '@/i18n/i18n'
import {
  resolveNodeLabel,
  resolvePresetLabel,
  WORKFLOW_PRESETS
} from '../../../workbench/workflow-presets'
import { loadRepoYamlWorkflows, projectBugfixPreset } from '../../../workbench/workflow-yaml'
import { loadEffectiveHarnessPolicy } from '../../../workbench/harness-policy-io'
import {
  projectWorkflowInput,
  startProjectWorkflow
} from '../../../workbench/project-workflow-start'
import {
  workflowCatalogKey,
  useWorkflowSelectionStore
} from '../../../workbench/workflow-selection-store'
import type { WorkflowWorkspace } from './native-chat-workflow-workspace'
import { chatWorkflowReader } from './native-chat-workflow-reader'
export async function submitChatWorkflow(
  owner: WorkflowWorkspace,
  workflowId: string,
  requestId: string,
  prompt: string,
  agent: AgentType
) {
  const reader = chatWorkflowReader(owner)
  const saved = useWorkflowSelectionStore.getState()
  const candidates = workflowId.startsWith('yaml:')
    ? await loadRepoYamlWorkflows(owner.path, undefined, reader)
    : WORKFLOW_PRESETS.filter((p) => !saved.hiddenPresetIds.includes(p.id))
  const selected = candidates.find((p) => p.id === workflowId)
  const base =
    selected?.id === 'bugfix'
      ? (projectBugfixPreset(
          await loadRepoYamlWorkflows(owner.path, undefined, reader),
          owner.path
        ) ?? selected)
      : selected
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
