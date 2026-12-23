import {
  isAgentStatusHooksEnabledForAgent,
  type AgentStatusHooksSettings
} from '../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { openCode2HookService, openCodeHookService } from './hook-service'

// Refresh running OpenCode 2 services on upgrade without waiting for a pane to rewrite the plugin.
export async function refreshInstalledOpenCodeStatusPlugins(
  settings: AgentStatusHooksSettings
): Promise<void> {
  for (const [agent, service] of [
    ['opencode', openCodeHookService],
    ['opencode2', openCode2HookService]
  ] as const) {
    if (isAgentStatusHooksEnabledForAgent(settings, agent)) {
      try {
        await service.refreshInstalledPlugins()
      } catch (error) {
        if (settings?.agentHookAdmission?.version !== 3) {
          throw error
        }
        console.warn(`[${agent}] Failed to refresh status plugins:`, error)
      }
    }
  }
}
