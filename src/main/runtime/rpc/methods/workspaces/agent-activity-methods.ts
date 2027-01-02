import { workspaceMethod } from '../method-by-permission'
import { readAgentOrchestrationProjectionRecords } from '../../../orchestration/addressing/orchestration-fleet-agent-status-snapshot'
import { readSessionParents } from '../../../orchestration/crew/session-worker-parent-lineage'
import {
  AGENT_ACTIVITY_ORCHESTRATION_METHOD,
  AgentActivityClearParams,
  AgentActivityOrchestrationParams,
  AgentActivitySessionParentsParams,
  AgentActivitySetReadParams,
  type AgentActivityOrchestrationResult
} from '../../../../../shared/rpc-contract/agent-activity/agent-activity-params'

// Desktop Agents-list read and clear for paired clients; the next worktree.ps already reflects them.
export const AGENT_ACTIVITY_METHODS = [
  workspaceMethod(
    'agentActivity.setRead',
    AgentActivitySetReadParams,
    async (params, { runtime }) => {
      await runtime.applyAgentPaneActivity({
        kind: params.read ? 'read' : 'unread',
        paneKeys: params.paneKeys,
        ...(params.upToTimestamp !== undefined ? { upToTimestamp: params.upToTimestamp } : {})
      })
      return { applied: true }
    }
  ),
  workspaceMethod('agentActivity.clear', AgentActivityClearParams, async (params, { runtime }) => {
    const upToTimestamp =
      params.upToTimestamp === undefined ? undefined : Math.min(params.upToTimestamp, Date.now())
    await runtime.applyAgentPaneActivity({
      kind: 'clear',
      paneKeys: params.paneKeys,
      ...(upToTimestamp !== undefined ? { upToTimestamp } : {})
    })
    return { applied: true }
  }),
  workspaceMethod(
    'agentActivity.sessionParents',
    AgentActivitySessionParentsParams,
    async ({ sessionIds }, { runtime }) =>
      readSessionParents(
        runtime.getExistingOrchestrationDb(),
        readAgentOrchestrationProjectionRecords(),
        sessionIds
      )
  ),
  // Paired desktops nest this host's workers by these; their own graph reply knows only their own Dispatches.
  workspaceMethod(
    AGENT_ACTIVITY_ORCHESTRATION_METHOD,
    AgentActivityOrchestrationParams,
    async (params, { runtime }): Promise<AgentActivityOrchestrationResult> =>
      runtime.readAgentOrchestrationSince(params.sinceRevision)
  )
]
