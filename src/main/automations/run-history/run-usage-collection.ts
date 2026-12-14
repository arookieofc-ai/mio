import type { AutomationUsageClient } from '../../../shared/backend/backend-service-contract'
import type { Automation } from '../../../shared/automations/automation-definition'
import {
  unavailableAutomationRunUsage,
  type AutomationRun,
  type AutomationRunUsage,
  type AutomationRunUsageUnavailableReason
} from '../../../shared/automations/history/automation-run'
import type { Store } from '../../persistence/loading-store/store'
import type { AutomationRunWriter } from './run-writer'

export async function collectAutomationRunUsage({
  automation,
  run,
  claudeUsage,
  codexUsage
}: {
  automation: Automation | undefined
  run: AutomationRun
  claudeUsage: AutomationUsageClient | null
  codexUsage: AutomationUsageClient | null
}): Promise<AutomationRunUsage> {
  const collectedAt = Date.now()
  const agent = automation?.agentId
  const provider = agent === 'claude' || agent === 'codex' ? agent : null
  const unavailable = (
    reason: AutomationRunUsageUnavailableReason,
    message: string
  ): AutomationRunUsage => unavailableAutomationRunUsage(collectedAt, provider, reason, message)

  if (!automation || run.status !== 'completed') {
    return unavailable('run_not_finished', 'Usage is only collected for completed automation runs.')
  }
  if (automation.executionTargetType === 'ssh') {
    return unavailable(
      'remote_usage_unavailable',
      'Remote automation usage is not available from local usage logs.'
    )
  }
  if (provider === null) {
    return unavailable('provider_unsupported', 'This agent does not report usage to Mio yet.')
  }
  const usage = provider === 'claude' ? claudeUsage : codexUsage
  const providerLabel = provider === 'claude' ? 'Claude' : 'Codex'
  if (!usage) {
    return unavailable('scan_failed', `${providerLabel} usage store is unavailable.`)
  }
  return usage
    .getAutomationRunUsage({
      worktreeId: run.workspaceId,
      terminalSessionId: run.terminalSessionId,
      startedAt: run.startedAt,
      completedAt: collectedAt
    })
    .catch(() =>
      unavailable('scan_failed', `${providerLabel} usage was unavailable when this run finished.`)
    )
}

export async function writeAutomationRunUsage(input: {
  store: Store
  runs: AutomationRunWriter
  run: AutomationRun
  claudeUsage: AutomationUsageClient | null
  codexUsage: AutomationUsageClient | null
}): Promise<AutomationRun> {
  const { store, run } = input
  const usage = await collectAutomationRunUsage({
    automation: store.findListedAutomation(run.automationId),
    run,
    claudeUsage: input.claudeUsage,
    codexUsage: input.codexUsage
  })
  // Retention may prune the finalized run while usage collection awaits.
  if (!store.listAutomationRuns(run.automationId).some((entry) => entry.id === run.id)) {
    return run
  }
  return input.runs.updateRun({
    runId: run.id,
    status: run.status,
    workspaceId: run.workspaceId,
    terminalSessionId: run.terminalSessionId,
    usage,
    error: run.error
  })
}
