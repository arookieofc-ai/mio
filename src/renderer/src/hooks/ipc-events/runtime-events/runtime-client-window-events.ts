import { emitAutomationsChangedWindowEvent } from '@/components/automations/events/automations-changed-window-event'
import { emitWorkspaceCleanupRunFinishedWindowEvent } from '@/components/workspace-cleanup/events/workspace-cleanup-run-finished-window-event'
import type { RuntimeClientEvent } from '../../../../../shared/remote-runtime/session-graph/runtime-client-events'
import {
  isLocalProxyRuntimeEnvironmentId,
  runtimeExecutionOwner
} from '../../../../../shared/execution-host/local-proxy-runtime-environment'
import { selectLaunchedChatInPlace } from '../session-tabs/launched-chat-selection'
import {
  cancelDesktopReveal,
  revealDesktopTarget
} from '../terminal/terminal-pane-reveal-ipc-bridge'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { emitPeerMailReturnedWindowEvent } from '@/lib/peer-mail-returned-window-event'
import { emitMcpServersChangedWindowEvent } from '@/lib/mcp-servers-changed-window-event'
import { emitAgentHooksChangedWindowEvent } from '@/lib/agent-hooks-changed-window-event'
import { emitAgentHookNoticeWindowEvent } from '@/lib/agent-hook-notice-window-event'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { noteRemoteAgentOrchestrationChanged } from '@/runtime/agent-orchestration/remote-agent-orchestration'
import { emitSettingsFileChangedWindowEvent } from '@/lib/settings-file-changed-window-event'
import { refreshAttentionEventStoreForRuntime } from '@/components/dashboard/inbox/attention-event-store'

/** Re-emits a server's events that renderer pages listen for as window events; true when handled. */
export function emitRuntimeClientWindowEvent(
  environmentId: string,
  event: RuntimeClientEvent
): boolean {
  if (event.type === 'attentionChanged') {
    refreshAttentionEventStoreForRuntime(environmentId)
    return true
  }
  if (event.type === 'selectLaunchedChatInPlace') {
    if (isLocalProxyRuntimeEnvironmentId(environmentId)) {
      selectLaunchedChatInPlace(event.worktreeId, event.tabId)
    }
    return true
  }
  if (event.type === 'localDesktopReveal' || event.type === 'cancelLocalDesktopReveal') {
    if (isLocalProxyRuntimeEnvironmentId(environmentId)) {
      if (event.type === 'cancelLocalDesktopReveal') {
        cancelDesktopReveal(event.requestId)
        return true
      }
      void revealDesktopTarget(event.request)
        .then((reply) =>
          callRuntimeRpc({ kind: 'environment', environmentId }, 'terminal.revealReply', reply)
        )
        .catch((error) => console.warn('Could not confirm pane reveal', error))
    }
    return true
  }
  if (event.type === 'automationsChanged') {
    // Why: without the environment the subscriber cannot attribute the changed authority.
    emitAutomationsChangedWindowEvent({
      environmentId,
      ...(event.selector ? { selector: event.selector } : {}),
      ...(event.reason ? { reason: event.reason } : {})
    })
    return true
  }
  if (event.type === 'peerMailReturned') {
    emitPeerMailReturnedWindowEvent(toRuntimeExecutionHostId(environmentId))
    return true
  }
  if (event.type === 'mcpServersChanged') {
    emitMcpServersChangedWindowEvent(toRuntimeExecutionHostId(environmentId))
    return true
  }
  if (event.type === 'agentHooksChanged') {
    emitAgentHooksChangedWindowEvent(runtimeExecutionOwner(environmentId))
    return true
  }
  if (event.type === 'agentHookNotice') {
    emitAgentHookNoticeWindowEvent({ ptyId: event.ptyId, notice: event.notice })
    return true
  }
  if (
    event.type === 'settingsFileStatusChanged' &&
    isLocalProxyRuntimeEnvironmentId(environmentId)
  ) {
    emitSettingsFileChangedWindowEvent(event.status)
    return true
  }
  if (event.type === 'agentOrchestrationChanged') {
    noteRemoteAgentOrchestrationChanged(environmentId)
    return true
  }
  if (event.type === 'workspaceCleanupRunFinished') {
    emitWorkspaceCleanupRunFinishedWindowEvent({ environmentId, run: event.run })
    return true
  }
  return false
}
