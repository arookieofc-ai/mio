import { createHash } from 'node:crypto'
import type { TmuxHookPane } from './tmux-client-attachment'
import { normalizeAgentStatusPayload } from '../../agent-status/contracts/agent-status-types'
import type { AgentStatusIpcPayload } from '../../agent-status/contracts/agent-status-ipc-payload'
import type { AgentHookEventPayload } from '../listener-event'
import type { AgentStatusStore } from '../../agent-status/store/agent-status-store'
import type {
  AgentStatusExecutionScope,
  AgentStatusPtySubject
} from '../../agent-status/contracts/agent-status-subject'

/** Commit the attachment projection in its owner's store, retaining the inner observation clock. */
export function commitTmuxSelectedStatus(
  store: AgentStatusStore,
  subject: AgentStatusPtySubject,
  event: AgentHookEventPayload,
  observedAt: number,
  stateStartedAt = observedAt,
  now = Date.now()
) {
  const previous = store.getParent(subject)
  const status = {
    ...event.payload,
    paneKey: subject.paneKey,
    tabId: event.tabId,
    worktreeId: subject.workspaceId,
    connectionId: event.connectionId,
    launchToken: event.launchToken,
    providerSession: event.providerSession,
    promptInteractionKey: event.promptInteractionKey,
    receivedAt: Math.max(now, (previous?.status?.receivedAt ?? -1) + 1),
    evidenceObservedAt: observedAt,
    stateStartedAt
  }
  const mutation = store.applyMutation({
    removeFacts: ['tmux.unavailable', 'tmux.source', 'tmux.tabId', 'tmux.launchToken'].map(
      (key) => ({ subject, key })
    ),
    parent: { subject, status, firstObservedAt: previous?.firstObservedAt ?? observedAt }
  })
  return mutation ? store.getParent(subject)?.status : undefined
}

/** Legacy wire projection is derived from the committed record, never a writable row cache. */
export function tmuxCanonicalStatusEvent(status: AgentStatusIpcPayload): AgentHookEventPayload {
  const payload = normalizeAgentStatusPayload(status)
  if (!payload) {
    throw new Error('Invalid committed tmux status')
  }
  return {
    paneKey: status.paneKey,
    tabId: status.tabId,
    worktreeId: status.worktreeId,
    connectionId: status.connectionId,
    source: status.agentType === 'opencode2' ? 'opencode2' : 'opencode',
    launchToken: status.launchToken,
    providerSession: status.providerSession,
    promptInteractionKey: status.promptInteractionKey,
    hasExplicitPrompt: status.prompt.length > 0,
    hostEvidenceObservedAt: status.evidenceObservedAt ?? status.receivedAt,
    hookEventName:
      status.state === 'done'
        ? 'SessionIdle'
        : status.state === 'waiting'
          ? status.toolName
            ? 'PermissionRequest'
            : 'AskUserQuestion'
          : 'SessionBusy',
    payload
  }
}

export function isTmuxInnerSubject(subject: { kind: string; paneKey?: string }): boolean {
  return subject.kind === 'pty' && subject.paneKey?.startsWith('tmux-inner:') === true
}

export function tmuxInnerSubject(
  scope: AgentStatusExecutionScope,
  outerPaneKey: string,
  tmux: TmuxHookPane
): AgentStatusPtySubject {
  const digest = createHash('sha256')
    .update(`${outerPaneKey}\0${tmux.socket}\0${tmux.pane}`)
    .digest('hex')
  return { ...scope, kind: 'pty', paneKey: `tmux-inner:${digest}` }
}
