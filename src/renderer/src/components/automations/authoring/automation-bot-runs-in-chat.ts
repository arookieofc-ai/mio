import { translate } from '@/i18n/i18n'
import { botAgentLabel } from '@/components/bots/bot-presentation'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import type {
  Automation,
  AutomationBotTarget
} from '../../../../../shared/automations/automation-definition'
import type { StableAutomationCatalogRef } from '../../../../../shared/automations/ownership/automation-owner-ref'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

/** Execution host that owns an automation catalog entry's host-scoped agent catalog. */
export function automationCatalogRefExecutionHostId(
  catalogRef?: Pick<StableAutomationCatalogRef, 'authority'> | null
): ExecutionHostId {
  return catalogRef?.authority.kind === 'runtime'
    ? toRuntimeExecutionHostId(catalogRef.authority.environmentId)
    : LOCAL_EXECUTION_HOST_ID
}

/** The chat a bot automation runs in when it names one, by the title saved with it. */
export function botTargetChatTitle(chat: NonNullable<AutomationBotTarget['chat']>): string {
  return chat.title || translate('automations.botTarget.runsInUntitledChat', 'An untitled chat')
}

/** The agent an automation's runs start on, by name. */
export function automationAgentLabel(automation: Pick<Automation, 'bot' | 'agentId'>): string {
  return automation.bot ? botAgentLabel(automation.agentId) : getAgentLabel(automation.agentId)
}
