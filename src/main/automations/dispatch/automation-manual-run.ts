import type { GitHubWorkflowIssue } from '../../../shared/automations/github-workflow-gate'
import {
  pipelineExecutionDefaultsFromBot,
  validatePipelineExecution,
  type PipelineExecutionDefaults,
  type PipelineNodeOverrides
} from '../../../shared/automations/pipeline-node-execution'
import { workflowAcceptsIssue } from '../../../shared/automations/workflow-issue-selection'
import type { Automation } from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import type { Store } from '../../persistence/loading-store/store'
import { activeGitHubWorkflowRun, latestAutomationEvent } from '../automation-trigger-runs'
import {
  captureLegacyRunTarget,
  resolveAutomationRunTarget,
  type AutomationRunTargetResult
} from '../ownership/run-target-resolution'
import type { AutomationRunWriter } from '../run-history/run-writer'
import { createDispatchableAutomationRun } from './workflow-checkout-reservation'

function manualRunPipelineDefaults(
  automation: Automation,
  target: AutomationRunTargetResult
): PipelineExecutionDefaults {
  if (target.ok && 'bot' in target) {
    return pipelineExecutionDefaultsFromBot(target.bot)
  }
  const setup = automation.bot?.agentSetup
  const model = setup?.launch?.model
  const effort = model ? setup?.launch?.options?.effort : undefined
  return {
    agent: setup?.agent ?? automation.agentId,
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {})
  }
}

export async function createManualAutomationRun({
  store,
  runs,
  automationId,
  issue,
  nodeOverrides,
  initialOnly,
  allowRemoteHostScheduling,
  launch
}: {
  store: Store
  runs: AutomationRunWriter
  automationId: string
  issue?: GitHubWorkflowIssue
  nodeOverrides?: PipelineNodeOverrides
  initialOnly?: boolean
  allowRemoteHostScheduling: boolean
  launch(automation: Automation, run: AutomationRun, target: AutomationRunTargetResult): void
}): Promise<AutomationRun> {
  const listed = store.findListedAutomation(automationId)
  if (!listed) {
    throw new Error('Automation not found.')
  }
  if (initialOnly) {
    const existing = store.listAutomationRuns(automationId).at(-1)
    if (existing) {
      return existing
    }
  }
  const hasOverrides = Boolean(nodeOverrides && Object.keys(nodeOverrides).length > 0)
  if (hasOverrides && !listed.pipeline) {
    throw new Error('Node overrides apply only to pipeline automations.')
  }
  if (issue) {
    if (!workflowAcceptsIssue(listed, issue)) {
      throw new Error('This workflow is not configured for the selected GitHub issue repository.')
    }
    const current = activeGitHubWorkflowRun(store.listAutomationRuns(automationId), issue)
    if (current) {
      return current
    }
  }
  const automation = captureLegacyRunTarget(store, listed, allowRemoteHostScheduling)
  const target = resolveAutomationRunTarget(store, automation, { allowRemoteHostScheduling })
  if (hasOverrides && automation.pipeline) {
    validatePipelineExecution(
      automation.pipeline.nodes,
      manualRunPipelineDefaults(automation, target),
      nodeOverrides
    )
  }
  const event = issue ? undefined : latestAutomationEvent(store, automation)
  const run = await createDispatchableAutomationRun(
    store,
    runs,
    target,
    automation,
    Date.now(),
    'manual',
    event,
    undefined,
    issue,
    hasOverrides ? nodeOverrides : undefined
  )
  // The durable pending row is the acknowledgement; launch owns everything after it.
  launch(automation, run, target)
  return run
}
