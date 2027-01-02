import { workspaceMethod } from '../method-by-permission'
import type { MioRuntimeService } from '../../../mio-runtime'
import {
  agentCommandOverrideDetectionOptions,
  type InstalledAgentDetectionOptions
} from '../../../../preflight/installed-agent-detection'
import { resolveQualifiedAgentDetectionHost } from './preflight-workspace-target'
import { listInstalledWorkspaceAgents } from './installed-agents'
import { runPreflightCheck } from '../../../../preflight/agent-detection'
import { detectRemoteWindowsTerminalCapabilities } from '../../../../ipc/preflight/preflight-remote-windows-terminal-capabilities'

import {
  assertAgentDetectionHostRunning,
  detectAgentsOnHost,
  refreshAgentsOnHost
} from '../../../../preflight/workspace-agent-detection'
import {
  PreflightAgentRefresh,
  PreflightAgentDetection,
  PreflightAgentModels,
  PreflightProjectAgentDetection,
  PreflightCheck,
  PreflightDetectRemoteAgents,
  PreflightDetectRemoteWindowsTerminalCapabilities
} from '../../../../../shared/rpc-contract/preflight/preflight-params'

/** This host's command overrides, so a configured CLI outside PATH is listed like a detected one. */
export function hostDetectionOptions(
  runtime: MioRuntimeService
): InstalledAgentDetectionOptions | undefined {
  try {
    return agentCommandOverrideDetectionOptions(
      runtime.requireStore().getSettings().agentCmdOverrides
    )
  } catch {
    // A runtime without its store still lists PATH-detected agents.
    return undefined
  }
}

export const PREFLIGHT_METHODS = [
  workspaceMethod('preflight.installedAgents', PreflightAgentDetection, (params, { runtime }) =>
    listInstalledWorkspaceAgents(runtime, params)
  ),
  workspaceMethod('preflight.agentModels', PreflightAgentModels, async (params, ctx) =>
    (await import('./workspace-agent-models')).readWorkspaceAgentModels(params, ctx)
  ),
  workspaceMethod('preflight.check', PreflightCheck, (params) => runPreflightCheck(params.force)),
  // Only the host knows the workspace's actual project runtime, including WSL.
  workspaceMethod(
    'preflight.detectAgents',
    PreflightProjectAgentDetection,
    async (params, { runtime }) => {
      if (params.project) {
        // Ungated: it serves a workspace create in that project, which boots the distro anyway.
        return runtime.detectProjectLaunchContext(params.project.repo)
      }
      const host = await resolveQualifiedAgentDetectionHost(runtime, params)
      // A client's inventory read is background work: it must not start a stopped WSL distro (E9).
      await assertAgentDetectionHostRunning(host)
      return detectAgentsOnHost(host, hostDetectionOptions(runtime))
    }
  ),
  workspaceMethod('preflight.detectRemoteAgents', PreflightDetectRemoteAgents, async (params) =>
    detectAgentsOnHost({ kind: 'ssh', connectionId: params.connectionId })
  ),
  workspaceMethod(
    'preflight.detectRemoteWindowsTerminalCapabilities',
    PreflightDetectRemoteWindowsTerminalCapabilities,
    async (params) => detectRemoteWindowsTerminalCapabilities(params)
  ),
  workspaceMethod('preflight.refreshAgents', PreflightAgentRefresh, async (params, { runtime }) => {
    const host = await resolveQualifiedAgentDetectionHost(runtime, params)
    await assertAgentDetectionHostRunning(host)
    return refreshAgentsOnHost(host, hostDetectionOptions(runtime), params.userInitiated)
  })
]
