import { runsCodexOverSsh } from '../../../ssh/direct/direct-ssh-agent'
import type { AgentSessionExecutionLocation } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { StructuredAgentCreateSupportReply } from '../../../../shared/agent-session/lifecycle/operations/structured-agent-create-support-reply'
import type { AgentCliInstallationProblem } from '../../../../shared/agent-launch/catalog/agent-cli-installation-problem'
import type { resolveHostStructuredAgentCreateSupport } from './structured-agent-launch-support'

/** Whether a new chat of `agent` can start at `location`, in the folder `workspacePath` names.
 *  `requireInstalledChatProgram` is for launches with no chat tab to offer Mio's install. */
export async function structuredAgentCreateSupportAt(
  input: Parameters<typeof resolveHostStructuredAgentCreateSupport>[0] & {
    location: AgentSessionExecutionLocation
    directTarget?: string | null
    agent: StructuredAgentId
    requireInstalledChatProgram?: boolean
  }
): Promise<StructuredAgentCreateSupportReply & { installation?: AgentCliInstallationProblem }> {
  const { resolveHostStructuredAgentCreateSupport: resolveSupport } =
    await import('./structured-agent-launch-support')
  const remoteCodex = runsCodexOverSsh(input.directTarget ?? null, input.agent)
  const support = await resolveSupport({ ...input, remoteCodex })
  if (support.supported && input.requireInstalledChatProgram && !remoteCodex) {
    const { structuredAgentChatProgramNeedsInstall } =
      await import('./structured-agent-availability')
    if (await structuredAgentChatProgramNeedsInstall(input.agent, input.runtime)) {
      return { supported: false, reason: 'chat-program' }
    }
  }
  return support
}
