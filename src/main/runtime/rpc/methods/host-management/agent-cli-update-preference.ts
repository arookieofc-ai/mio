import { InvalidArgumentError, type RpcContext } from '../../core'
import {
  getActiveAgentCliPolicy,
  getActiveTeamCapabilities
} from '../../../../mio-profiles/cloud-auth/active-team-capabilities'
import { managesUpdates } from '../../../../../shared/mio-profiles/mio-cloud-team-policy'
import {
  agentCliUpdateSettingsForMode,
  type AgentCliUpdateMode
} from '../../../../../shared/updater/agent-cli-update-mode'

export function canChooseAutomaticUpdates(context: RpcContext): boolean {
  return (
    context.localDesktop === true ||
    (!context.pairedDeviceId &&
      context.caller?.kind !== 'paired-device' &&
      (context.callerScope?.kind ?? 'owner') === 'owner')
  )
}

export function checkedAgentCliPreference(
  context: RpcContext,
  {
    agentCliUpdateMode,
    checkAgentCliUpdates
  }: { agentCliUpdateMode?: AgentCliUpdateMode; checkAgentCliUpdates?: boolean }
) {
  if (agentCliUpdateMode === undefined && checkAgentCliUpdates === undefined) {
    return
  }
  const mode = agentCliUpdateMode ?? (checkAgentCliUpdates ? 'remind' : 'off')
  if (
    getActiveAgentCliPolicy() !== 'member' ||
    (mode === 'auto' &&
      (!canChooseAutomaticUpdates(context) ||
        managesUpdates(getActiveTeamCapabilities()?.teamPolicy)))
  ) {
    throw new InvalidArgumentError('This host does not allow that CLI update preference.')
  }
  return agentCliUpdateSettingsForMode(mode)
}
