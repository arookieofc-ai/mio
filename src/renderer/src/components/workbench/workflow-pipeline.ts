import { workflowStepGroups } from './workflow-step-groups'
import { compileBugfixPipeline } from './bugfix-pipeline'
import {
  AutomationPipelineSchema,
  type AutomationPipelineNode,
  type PipelineEdge
} from '../../../../shared/automations/automation-pipeline'
import { ANALYZE_SHIFT_LEFT_PROMPT_GUIDANCE } from '../../../../shared/automations/shift-left-alignment'
import type { HarnessPolicy } from '../../../../shared/harness/harness-policy'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { WorkflowAgentSelection } from './workflow-agent-turn'
import type { WorkflowNodeDef, WorkflowPreset } from './workflow-presets'

const MAX_REPAIR_ATTEMPTS = 2

function workerNode(
  id: string,
  label: string,
  node: WorkflowNodeDef,
  selection: WorkflowAgentSelection,
  task: string
): AutomationPipelineNode {
  const agent = node.agent ?? selection.agent
  if (!isTuiAgent(agent)) {
    throw new Error(`Unknown workflow agent: ${agent}`)
  }
  const model =
    node.model ?? (agent === selection.draft?.agent ? selection.draft.choices.model : undefined)
  return {
    id,
    name: label,
    prompt: [node.instruction ?? node.defaultDescription, task].filter(Boolean).join('\n\n'),
    workerLaunch: { agent, model }
  }
}

/** Legacy Workbench YAML stays a list of steps; the host executes its compiled Run graph. */
export function compileWorkflowPipeline(
  preset: WorkflowPreset,
  harnessPolicy: HarnessPolicy,
  selection: WorkflowAgentSelection,
  labelOf: (node: WorkflowNodeDef) => string,
  detectedVerifyCommand?: string | null
) {
  if (preset.configurationError) {
    throw new Error(preset.configurationError)
  }
  if (preset.id === 'bugfix' || preset.projectVerify || preset.regression) {
    return compileBugfixPipeline(
      preset.regression ?? 'from-run',
      selection,
      harnessPolicy,
      preset.projectVerify ?? detectedVerifyCommand ?? undefined
    )
  }
  if (new Set(preset.nodes.map((node) => node.id)).size !== preset.nodes.length) {
    throw new Error('Each workflow step needs a unique ID.')
  }
  const { primary, repairFor, duplicateRepair } = workflowStepGroups(preset.nodes)
  if (duplicateRepair) {
    throw new Error(`Check ${duplicateRepair} has more than one repair step.`)
  }
  const nodes: AutomationPipelineNode[] = []
  const edges: PipelineEdge[] = []
  const needCompletion = harnessPolicy.rules.commitPerFeature.mode === 'block'
  const addEdge = (from: string, to: string | undefined) => {
    if (to) {
      edges.push({ from, to })
    }
  }
  for (const [index, node] of primary.entries()) {
    const id = `step-${index + 1}`
    const next =
      index + 1 < primary.length ? `step-${index + 2}` : needCompletion ? 'completion' : undefined
    const label = labelOf(node)
    if (node.kind === 'analyze' || node.kind === 'implement') {
      const compiled = workerNode(
        id,
        label,
        node,
        selection,
        node.kind === 'analyze'
          ? ANALYZE_SHIFT_LEFT_PROMPT_GUIDANCE
          : 'Implement the required changes in this workspace. Leave changes uncommitted for verification.'
      )
      nodes.push(node.kind === 'analyze' ? { ...compiled, alignOnHighRisk: true } : compiled)
      addEdge(id, next)
      continue
    }
    if (node.kind === 'cli' && !node.instruction?.trim()) {
      throw new Error(`Set a shell command for ${label}.`)
    }
    if (node.kind === 'commit') {
      const commitId = `${id}-commit`
      nodes.push(
        workerNode(
          id,
          label,
          node,
          selection,
          `Read all pending changes and report the Git commit message in a single gitcommit block. Do not stage or commit anything. Commit format: ${JSON.stringify(harnessPolicy.rules.commitFormat)}`
        )
      )
      nodes.push({
        id: commitId,
        name: label,
        prompt: 'Validate the commit message and commit the checked changes.',
        testGate: {
          command: 'git commit',
          workingTree: true,
          operation: 'commit',
          replay: 'never',
          timeoutSeconds: 600,
          passed: next
        }
      })
      addEdge(id, commitId)
      addEdge(commitId, next)
      continue
    }
    const failed = node.kind === 'verify' ? `${id}-repair` : undefined
    if (failed) {
      const repair = repairFor.get(node.id)
      nodes.push(
        workerNode(
          failed,
          repair ? labelOf(repair) : 'Fix failed checks',
          repair ?? {
            ...node,
            instruction: undefined,
            defaultDescription: 'Fix the reported check failure.'
          },
          selection,
          'Use the preceding check output. Fix its cause while preserving its assertions. Leave rerunning the command to the workflow.'
        )
      )
      addEdge(id, failed)
      addEdge(failed, id)
    }
    nodes.push({
      id,
      name: label,
      prompt: node.defaultDescription,
      testGate: {
        command:
          node.kind === 'accept'
            ? 'mio review'
            : node.instruction?.trim() ||
              detectedVerifyCommand ||
              harnessPolicy.rules.preCommitGate.commands[0] ||
              'pnpm check:changed',
        workingTree: true,
        shell: node.shell,
        ...(node.kind === 'cli' ? { replay: 'never' as const } : {}),
        ...(node.kind === 'accept' ? { operation: 'review' as const } : {}),
        ...(node.kind === 'verify' ? { maxAttempts: MAX_REPAIR_ATTEMPTS + 1 } : {}),
        timeoutSeconds: node.kind === 'accept' ? 300 : 600,
        passed: next,
        failed
      }
    })
    addEdge(id, next)
  }
  if (needCompletion) {
    nodes.push({
      id: 'completion',
      prompt: 'Check that this workflow leaves no uncommitted feature changes.',
      testGate: {
        command: 'git status',
        workingTree: true,
        operation: 'completion',
        timeoutSeconds: 60
      }
    })
  }
  return AutomationPipelineSchema.parse({ entry: 'step-1', nodes, edges, harnessPolicy })
}
