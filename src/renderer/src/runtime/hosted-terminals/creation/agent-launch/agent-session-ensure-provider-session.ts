import type { RuntimeCapability } from '../../../../../../shared/remote-runtime/protocol/protocol-version'
import type {
  AgentProviderSessionMetadata,
  SleepingAgentLaunchConfig
} from '../../../../../../shared/agent-session/lifecycle/agent-session-resume'
import {
  AGENT_SESSION_RESUME_EFFORT_RUNTIME_CAPABILITY,
  AGENT_SESSION_RESUME_FORK_PARENT_CAPABILITY
} from '../../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import { AGENT_SESSION_RESTORE_SOURCE_PANE_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { runtimeEnvironmentSupportsCapability } from '../../../rpc/compatibility/runtime-capability-proof'
import { isRuntimeCompatBlockError } from '../../../rpc/compatibility/runtime-protocol-compat'
import { toHostSessionPaneKey } from '../../../../../../shared/workspace-layout/terminal-surface-id'

/** The provider session an ensureAgentSession call may send to this host; older hosts' strict schema rejects `cwd` and `permissionMode`, and older hosts' also `effort`. */
export async function agentSessionEnsureResumeOptions(
  environmentId: string,
  providerSession: AgentProviderSessionMetadata,
  launch: SleepingAgentLaunchConfig | undefined
): Promise<{
  providerSession: AgentProviderSessionMetadata
  ompResumeFilePath?: string
  forkParentSessionId?: string
}> {
  const { cwd: _cwd, effort, permissionMode: _permissionMode, ...identity } = providerSession
  const withEffort =
    effort && (await hostAccepts(environmentId, AGENT_SESSION_RESUME_EFFORT_RUNTIME_CAPABILITY))
  const parent = launch?.forkParentSessionId
  return {
    providerSession: withEffort ? { ...identity, effort } : identity,
    ...(launch?.ompResumeFilePath ? { ompResumeFilePath: launch.ompResumeFilePath } : {}),
    ...(parent && (await hostAccepts(environmentId, AGENT_SESSION_RESUME_FORK_PARENT_CAPABILITY))
      ? { forkParentSessionId: parent }
      : {})
  }
}

async function hostAccepts(environmentId: string, capability: RuntimeCapability): Promise<boolean> {
  try {
    return await runtimeEnvironmentSupportsCapability(environmentId, capability)
  } catch (error) {
    if (isRuntimeCompatBlockError(error)) {
      throw error
    }
    return false
  }
}

/** The source pane a saved restore names, in the host's own keys, for hosts whose strict schema accepts it. */
export async function restoreSourcePaneOptions(
  environmentId: string,
  paneKey: string
): Promise<{ restoreSourcePaneKey?: string }> {
  try {
    return (await runtimeEnvironmentSupportsCapability(
      environmentId,
      AGENT_SESSION_RESTORE_SOURCE_PANE_RUNTIME_CAPABILITY
    ))
      ? { restoreSourcePaneKey: toHostSessionPaneKey(paneKey) }
      : {}
  } catch (error) {
    if (isRuntimeCompatBlockError(error)) {
      throw error
    }
    return {}
  }
}
