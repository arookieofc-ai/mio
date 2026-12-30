import type { AutomationUsageClient } from '../../../shared/backend/backend-service-contract'
import type { Automation } from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import type { PublishAutomationsChanged } from '../../../shared/remote-runtime/session-graph/runtime-client-events'
import type * as Launch from './automation-launch'
import type { AutomationRunTerminalObserver } from '../observation/run-completion-watcher'
import type { RunTerminalRetention } from '../terminal-retention/run-terminal-retention'
import type { AutomationService } from '../automation-service'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'

export type AutomationServiceOptions = {
  tickMs?: number
  claudeUsage?: AutomationUsageClient
  codexUsage?: AutomationUsageClient
  allowRemoteHostScheduling?: boolean
  terminalLauncher?: Launch.AutomationTerminalLauncher
  botDispatcher?: Launch.AutomationBotLauncher
  onRunRefused?: (automation: Automation, error: string) => void
  onRunCompleted?: (run: AutomationRun) => void | Promise<void>
  chatDispatcher?: Launch.AutomationChatLauncher
  terminalObserver?: AutomationRunTerminalObserver
  isHostQuitting?: () => boolean
  onAutomationsChanged?: PublishAutomationsChanged
  /** Called once after a run completes successfully and usage has been persisted. */
  onRunCompleted?: (run: AutomationRun) => void | Promise<void>
  runTerminalRetention?: (service: AutomationService) => RunTerminalRetention
}
