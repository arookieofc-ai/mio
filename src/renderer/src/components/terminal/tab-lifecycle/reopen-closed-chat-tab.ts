import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import {
  activateAiVaultStructuredSession,
  structuredSessionOpenFeedback
} from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { waitForStructuredAgentSessionTabRetirement } from '@/runtime/native-chat/tab-retirement/structured-agent-session-host-tab-retirement'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import type { ClosedChatTabSnapshot } from '@/store/slices/tabs/recently-closed-chat-tabs'
import { restoreRecentlyClosedTabPosition } from '@/store/slices/tabs/recently-closed-tab-position'

/** `gone`: its host no longer has the chat. `failed`: the user was told, with Retry where it may help.
 *  `superseded`: the user moved on first, so nothing was shown. */
export type ClosedChatReopen = 'opened' | 'gone' | 'failed' | 'superseded'

/** Shows the same conversation again, as opening it from Session History does, where its tab was. */
export async function reopenClosedChatTab(
  worktreeId: string,
  chat: ClosedChatTabSnapshot
): Promise<ClosedChatReopen> {
  const target = ipcOrRuntimeTargetForHostId(chat.executionHostId)
  if (!target) {
    structuredSessionOpenFeedback.hostCannotOpen(chat.agent)
    return 'failed'
  }
  const before = useAppStore.getState()
  await waitForStructuredAgentSessionTabRetirement(target, worktreeId, chat.sessionId)
  const current = useAppStore.getState()
  if (
    current.activeWorktreeId !== before.activeWorktreeId ||
    current.activeView !== before.activeView ||
    current.activeWorkspaceExecutionHostId !== before.activeWorkspaceExecutionHostId
  ) {
    return 'superseded'
  }
  let gone = false
  const opened = await activateAiVaultStructuredSession(
    {
      structuredSession: { sessionId: chat.sessionId, workspaceId: worktreeId },
      agent: chat.agent
    },
    {
      feedback: {
        ...structuredSessionOpenFeedback,
        gone: () => {
          gone = true
        }
      },
      retry: () => reopenClosedChatTab(worktreeId, chat)
    },
    target
  )
  if (gone || !opened) {
    return gone ? 'gone' : 'failed'
  }
  const state = useAppStore.getState()
  const { unifiedTabsByWorktree, setUnifiedTabColor, pinTab } = state
  const tab = unifiedTabsByWorktree[worktreeId]?.find(
    (entry) =>
      entry.contentType === 'agent-session' &&
      entry.entityId === chat.sessionId &&
      structuredAgentSessionOwnerForTab(state, entry) === chat.executionHostId
  )
  if (!tab) {
    // Its host opened it in the workspace it has since moved to.
    return 'opened'
  }
  if (chat.position?.isPinned && !tab.isPinned) {
    pinTab(tab.id, { recordInteraction: false })
  }
  restoreRecentlyClosedTabPosition(
    useAppStore.getState,
    worktreeId,
    chat.sessionId,
    chat.position,
    tab.id
  )
  if (chat.color && tab.color !== chat.color) {
    setUnifiedTabColor(tab.id, chat.color, { recordInteraction: false })
  }
  return 'opened'
}
