import { findTabByIdOrChatAlias } from '../../../../../shared/agent-session/view/structured-agent-session-tab'
import { LOCAL_STRUCTURED_SESSION_OWNER } from '@/runtime/native-chat/local-sessions/local-structured-session-owner'
import {
  recordWebSessionFocusIntent,
  resolveWebSessionVisibleTabId
} from '@/runtime/web-session-tabs-sync/navigation/web-session-focus-intent'
import { useAppStore } from '../../../store/index'
import { resolveWindowTabIdForHostTab } from './host-session-tab-target'

export function selectLaunchedChatWhenListed(worktreeId: string, hostTabId: string): void {
  const store = useAppStore.getState()
  const populated = (store.unifiedTabsByWorktree[worktreeId] ?? []).length > 0
  recordWebSessionFocusIntent(
    { environmentId: LOCAL_STRUCTURED_SESSION_OWNER },
    worktreeId,
    hostTabId,
    undefined,
    // During provisioning the Setup tab may appear before the chat.
    populated ? resolveWebSessionVisibleTabId(store, worktreeId) : undefined
  )
}

export function selectLaunchedChatInPlace(worktreeId: string, hostTabId: string): void {
  const store = useAppStore.getState()
  const localTabId = resolveWindowTabIdForHostTab(worktreeId, hostTabId)
  const tab = findTabByIdOrChatAlias(store.unifiedTabsByWorktree[worktreeId], localTabId)
  if (!tab) {
    selectLaunchedChatWhenListed(worktreeId, hostTabId)
    return
  }
  if (tab.contentType === 'agent-session') {
    store.focusGroup(worktreeId, tab.groupId)
    store.activateTab(tab.id, { worktreeId, recordFocus: false })
    store.setActiveTabType('agent-session', worktreeId)
  }
}
