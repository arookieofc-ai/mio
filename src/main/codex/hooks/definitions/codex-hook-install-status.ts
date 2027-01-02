import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { hooksJsonErrorStatus } from '../../../agent-hooks/installation/configuration/hooks-json-read'

export function codexHookStatus(
  configPath: string,
  state: AgentHookInstallState,
  managedHooksPresent: boolean,
  detail: string | null = null
): AgentHookInstallStatus {
  return { agent: 'codex', state, configPath, managedHooksPresent, detail }
}

export function codexHooksReadError(
  configPath: string,
  unparsable?: boolean
): AgentHookInstallStatus {
  return hooksJsonErrorStatus('codex', configPath, 'Could not parse Codex hooks.json', unparsable)
}
