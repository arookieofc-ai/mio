import type { z } from 'zod'
import { installedAgentRefusal } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { PreflightAgentModels } from '../../../../../shared/rpc-contract/preflight/preflight-params'
import { getPreflightWslTarget } from '../../../../ipc/preflight/preflight-runtime-target'
import { runsCodexOverSsh } from '../../../../ssh/direct/direct-ssh-agent'
import { directChatTarget } from '../../../../ssh/direct/direct-ssh-chat'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import type { RpcContext } from '../../core'
import { requireStructuredAgentAudience } from '../structured-sessions/creation/structured-agent-session-gate'
import { readInstalledAgentsOnHost, readOnWorkspaceAgentHost } from './installed-agents'

export function readWorkspaceAgentModels(
  params: z.infer<typeof PreflightAgentModels>,
  ctx: RpcContext
) {
  const { agent } = params
  requireStructuredAgentAudience(ctx, agent)
  return readOnWorkspaceAgentHost(
    ctx.runtime,
    params,
    { method: 'preflight.agentModels', agent },
    async (host, path) => {
      const direct = directChatTarget(params.worktreeHostId)
      if (direct && agent !== 'codex' && agent !== 'claude') {
        throw new OrchestrationError(
          'capability_unsupported',
          'Direct SSH workspaces support model discovery for local Codex and Claude chats.'
        )
      }
      if (
        host.kind !== 'local' ||
        getPreflightWslTarget(host.context) ||
        runsCodexOverSsh(direct, agent)
      ) {
        throw new OrchestrationError(
          'capability_unsupported',
          'This workspace runs agents outside the native Mio host. Query a Mio runtime running on its execution host.'
        )
      }
      // An unresolved folder could return the host account's models.
      const workspacePath =
        path &&
        (await ctx.runtime.resolveStructuredAgentCatalogWorkspacePath(`id:${params.worktreeId}`, {
          hostId: params.worktreeHostId,
          path
        }))
      if (!workspacePath) {
        throw new OrchestrationError(
          'resource_server_mismatch',
          'Mio could not verify the workspace folder for this model catalog. Check the workspace with mio worktree show.'
        )
      }
      const { agents, settings } = await readInstalledAgentsOnHost(ctx.runtime, host, agent)
      const refusal = installedAgentRefusal(agent, agents, settings.disabledTuiAgents)
      if (refusal) {
        throw new OrchestrationError(refusal.code, refusal.message, refusal.data)
      }
      const catalog = await ctx.runtime.structuredAgentModelCatalog()
      return catalog
        ? catalog.read({ agent, workspacePath, waitForListing: true, progress: false })
        : { origin: 'unknown' }
    }
  )
}
