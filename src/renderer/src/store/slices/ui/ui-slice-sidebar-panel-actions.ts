import type { UISlice, UISliceSet } from './ui-slice-contract'
import { SIDEBAR_CHAT_DEFAULT_WIDTH } from '@/app-shell/sidebar-chat-dock'

export function createUiSidebarPanelActions(set: UISliceSet): Partial<UISlice> {
  return {
    sidebarBody: 'sessions',
    setSidebarBody: (body) =>
      set({ sidebarBody: body, sidebarBotsSelected: false, sidebarChatSelected: false }),
    sidebarBotsSelected: false,
    setSidebarBotsSelected: (selected) =>
      set(
        selected
          ? { sidebarBotsSelected: true, sidebarChatSelected: false }
          : { sidebarBotsSelected: false }
      ),
    sidebarChatSelected: false,
    setSidebarChatSelected: (selected) =>
      set(
        selected
          ? { sidebarChatSelected: true, sidebarBotsSelected: false }
          : { sidebarChatSelected: false }
      ),
    sidebarChatWidth: SIDEBAR_CHAT_DEFAULT_WIDTH,
    setSidebarChatWidth: (width) => set({ sidebarChatWidth: width })
  }
}
