import { useAppStore } from '@/store/index'
import { requestBackgroundTerminalWorktreeMount } from '@/components/terminal/workspace-mounting/background-terminal-worktree-mount'
import {
  nativeChatComposerSelection,
  waitForNativeChatComposerHandoff
} from '@/components/native-chat/composer/focus/native-chat-composer-mount'
import { captureNativeChatComposerFocusIntent } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'
import { moveStructuredAgentLaunchDraft } from '@/lib/agent-session/launch/structured-agent-session-launch-draft'
import { getStructuredAgentSessionLaunchOwner } from '@/lib/agent-session/launch/structured-agent-session-launch-registry'

const HANDOFF_READY_TIMEOUT_MS = 5000

type HandoffArgs = {
  tabId: string | null
  sourceScope: string
  creationId: string
  worktreeId: string
  shouldActivateOnCompletion: boolean
  abandonedSignal: AbortSignal
  revealAbandonedSignal: AbortSignal
}

export async function handOffStructuredWorktreeDraft({
  tabId,
  sourceScope,
  creationId,
  worktreeId,
  shouldActivateOnCompletion,
  abandonedSignal,
  revealAbandonedSignal
}: HandoffArgs): Promise<void> {
  const tab = tabId ? useAppStore.getState().getTab(tabId) : null
  if (tab?.contentType !== 'agent-session') {
    return
  }
  const state = useAppStore.getState()
  if (
    shouldActivateOnCompletion &&
    state.activeView === 'terminal' &&
    state.activePendingCreationId === creationId
  ) {
    requestBackgroundTerminalWorktreeMount({ worktreeId, tabIds: [tab.id] })
    await waitForNativeChatComposerHandoff(
      sourceScope,
      tab.id,
      revealAbandonedSignal,
      HANDOFF_READY_TIMEOUT_MS
    )
  }
  if (abandonedSignal.aborted) {
    return
  }
  const selection = revealAbandonedSignal.aborted
    ? undefined
    : nativeChatComposerSelection(sourceScope)
  if (selection) {
    captureNativeChatComposerFocusIntent().request(tab.id)
  }
  const executionHostId = tab.executionHostId ?? getStructuredAgentSessionLaunchOwner(tab.entityId)
  if (executionHostId) {
    moveStructuredAgentLaunchDraft(
      { sessionId: tab.entityId, worktreeId, executionHostId },
      sourceScope,
      selection
    )
  }
}
