import type { AutomationUsageClient } from '../../../shared/backend/backend-service-contract'
import type { Automation } from '../../../shared/automations/automation-definition'
import {
  unavailableAutomationRunUsage,
  type AutomationRun,
  type AutomationRunUsage,
  type AutomationRunUsageUnavailableReason
} from '../../../shared/automations/history/automation-run'
import { agentSessionProviderHandleChainHead } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { Store } from '../../persistence/loading-store/store'
import { readAgentSessionRecordStore } from '../../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { AutomationRunWriter } from './run-writer'

/**
 * A chat run's record names the agent it ran on, which its automation (or bot) may have switched
 * since, and the provider's session id, which the usage index keys exactly (#55925).
 */
function resolveRunUsageSource(
  run: AutomationRun,
  automation: Automation
): { agent: string; providerSessionId: string | null } {
  const record =
    run.sessionKind === 'chat' && run.chatSessionId
      ? readAgentSessionRecordStore()?.getRecord(run.chatSessionId)
      : null
  if (!record) {
    return { agent: automation.agentId, providerSessionId: null }
  }
  return {
    agent: record.provider,
    providerSessionId:
      agentSessionProviderHandleChainHead(record.providerHandleChain)?.handle.nativeId ?? null
  }
}

function getAutomationUsageProvider(agent: string | undefined): AutomationRunUsage['provider'] {
  return agent === 'codex' || agent === 'claude' ? agent : null
}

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
  const unavailable = (
    provider: AutomationRunUsage['provider'],
    reason: AutomationRunUsageUnavailableReason,
    message: string
  ): AutomationRunUsage => unavailableAutomationRunUsage(collectedAt, provider, reason, message)

  if (!automation || run.status !== 'completed') {
    return unavailable(
      getAutomationUsageProvider(automation?.agentId),
      'run_not_finished',
      'Usage is only collected for completed automation runs.'
    )
  }
  const { agent, providerSessionId } = resolveRunUsageSource(run, automation)
  const provider = getAutomationUsageProvider(agent)
  if (automation.executionTargetType === 'ssh') {
    return unavailable(
      provider,
      'remote_usage_unavailable',
      'Remote automation usage is not available from local usage logs.'
    )
  }
  if (provider === null) {
    return unavailable(null, 'provider_unsupported', 'This agent does not report usage to Mio yet.')
  }
  const usage = provider === 'claude' ? claudeUsage : codexUsage
  const providerLabel = provider === 'claude' ? 'Claude' : 'Codex'
  if (!usage) {
    return unavailable(provider, 'scan_failed', `${providerLabel} usage store is unavailable.`)
  }
  return usage
    .getAutomationRunUsage({
      worktreeId: run.workspaceId,
      terminalSessionId: run.terminalSessionId,
      providerSessionId,
      startedAt: run.startedAt,
      completedAt: collectedAt
    })
    .catch(() =>
      unavailable(
        provider,
        'scan_failed',
        `${providerLabel} usage was unavailable when this run finished.`
      )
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
