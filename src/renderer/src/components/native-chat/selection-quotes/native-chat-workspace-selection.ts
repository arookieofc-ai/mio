import type { JSONContent } from '@tiptap/react'
// "Add to chat" from a file, preview or terminal: the selection goes, unsent, to the agent the user picks.
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { isStructuredTab } from '../../../../../shared/agent-session/view/structured-agent-session-tab'
import {
  isTerminalLeafId,
  makePaneKey
} from '../../../../../shared/workspace-layout/stable-pane-id'
import type { AppState } from '@/store/types'
import { useAppStore } from '@/store'
import type { AgentMessageTarget } from '@/lib/agent-session/messaging/agent-message-target'
import { sendMessageToAgent } from '@/lib/agent-session/messaging/agent-message-send'
import { toast } from 'sonner'
import type { AddToChatSource } from './add-to-chat-point-menu'
import {
  activeAgentNotesSendFailureMessage,
  type ActiveAgentNotesSendResult
} from '@/lib/agent-session/messaging/terminal/active-agent-note-send-result'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { activateTerminalTabOnOwner } from '@/lib/workspace/tabs/terminal-tab-owner-activation'
import { requestNativeChatComposerFocus } from '../composer/focus/native-chat-composer-focus-intent'
import { structuredAgentSessionDraftScopeKey } from '../drafts/native-chat-draft-scope'
import { appendQuoteToChatDraft } from '../drafts/native-chat-selection-quote-draft'

type WorkspaceChatState = Pick<AppState, 'unifiedTabsByWorktree' | 'terminalLayoutsByTabId'>

/** `chatLeafId` is set for a chat over a terminal, whose split can hold shells beside the chat. */
type WorkspaceChatTarget = { tab: Tab; scopeKey: string; chatLeafId?: string }

function recipientTab(state: WorkspaceChatState, worktreeId: string, target: AgentMessageTarget) {
  return state.unifiedTabsByWorktree[worktreeId]?.find((item) =>
    target.kind === 'terminal'
      ? item.contentType === 'terminal' && item.entityId === target.tabId
      : isStructuredTab(item) && item.entityId === target.sessionId
  )
}

export function addAgentSelection(
  worktreeId: string,
  target: AgentMessageTarget,
  quote: string,
  { canSendPrompt, draftDocument }: Pick<AddToChatSource, 'canSendPrompt' | 'draftDocument'>
) {
  if (canSendPrompt) {
    const tab = recipientTab(useAppStore.getState(), worktreeId, target)
    if (!tab || !canSendPrompt(tab.executionHostId)) {
      return
    }
  }
  void addQuoteToAgent(worktreeId, target, quote, draftDocument).then((result) => {
    if (result.status !== 'sent') {
      toast.info(
        activeAgentNotesSendFailureMessage(result.status, {
          explicitTarget: true,
          subject: 'selection'
        })
      )
    }
  })
}

/**
 * The composer an agent target can take a quote into: a Chat UI chat, or a terminal shown as chat
 * whose chat is that agent's pane. A plain terminal agent has no composer to hold unsent text.
 */
export function workspaceChatTargetFor(
  state: WorkspaceChatState,
  worktreeId: string,
  target: AgentMessageTarget
): WorkspaceChatTarget | null {
  const tab = recipientTab(state, worktreeId, target)
  if (target.kind === 'structured-session') {
    return tab ? { tab, scopeKey: structuredAgentSessionDraftScopeKey(tab.entityId) } : null
  }
  if (tab?.viewMode !== 'chat') {
    return null
  }
  const chatLeafId = state.terminalLayoutsByTabId[target.tabId]?.chatLeafId
  return chatLeafId === target.leafId && isTerminalLeafId(chatLeafId)
    ? { tab, scopeKey: makePaneKey(tab.entityId, chatLeafId), chatLeafId }
    : null
}

/** Appends the quote to the picked chat's draft, then shows that chat; nothing is sent. */
export function addQuoteToWorkspaceChat(
  worktreeId: string,
  target: AgentMessageTarget,
  quote: string,
  quoteDocument?: JSONContent
): boolean {
  const state = useAppStore.getState()
  const chat = workspaceChatTargetFor(state, worktreeId, target)
  if (!chat) {
    return false
  }
  appendQuoteToChatDraft(chat.scopeKey, quote, quoteDocument)
  const { tab, chatLeafId } = chat
  if (!chatLeafId) {
    activateStructuredAgentSessionTab({ worktreeId, tabId: tab.id })
    return true
  }
  revealTerminalPane(worktreeId, tab, chatLeafId)
  requestNativeChatComposerFocus(tab.entityId)
  return true
}

function revealTerminalPane(worktreeId: string, tab: Tab, leafId: string): void {
  const state = useAppStore.getState()
  state.focusGroup(worktreeId, tab.groupId)
  state.activateTab(tab.id, { worktreeId })
  // Activating the leaf, not the tab, is what hands it focus (a chat leaf passes it to its
  // composer); an expanded pane beside it would hide it, so that collapses as moving to another pane does.
  activateTabAndFocusPane(tab.entityId, leafId, { collapseExpandedPane: true })
  activateTerminalTabOnOwner(worktreeId, tab.entityId, leafId)
}

/**
 * Puts the quote where the picked agent takes input, never sending it: a chat's composer, or a
 * plain terminal agent's input through the notes send's guarded paste without its Enter.
 */
export async function addQuoteToAgent(
  worktreeId: string,
  target: AgentMessageTarget,
  quote: string,
  quoteDocument?: JSONContent
): Promise<ActiveAgentNotesSendResult> {
  if (addQuoteToWorkspaceChat(worktreeId, target, quote, quoteDocument)) {
    return { status: 'sent' }
  }
  if (target.kind !== 'terminal') {
    return { status: 'not-writable', code: 'session-send-refused' }
  }
  const result = await sendMessageToAgent({ worktreeId, target, prompt: quote, submit: false })
  const tab = recipientTab(useAppStore.getState(), worktreeId, target)
  if (result.status === 'sent' && tab) {
    revealTerminalPane(worktreeId, tab, target.leafId)
  }
  return result
}
