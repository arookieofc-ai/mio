import type { UISlice, UISliceSet } from './ui-slice-contract'
import { SIDEBAR_CHAT_DEFAULT_WIDTH } from '@/app-shell/sidebar-chat-dock'

export function createUiSidebarPanelActions(set: UISliceSet): Partial<UISlice> {
  return {
    sidebarBody: 'sessions',
    setSidebarBody: (body) => set({ sidebarBody: body, sidebarBotsSelected: false }),
    sidebarBotsSelected: false,
    setSidebarBotsSelected: (selected) => set({ sidebarBotsSelected: selected }),
    sidebarChatDetailOpen: false,
    setSidebarChatDetailOpen: (open) => set({ sidebarChatDetailOpen: open }),
    sidebarChatWidth: SIDEBAR_CHAT_DEFAULT_WIDTH,
    setSidebarChatWidth: (width) => set({ sidebarChatWidth: width })
  }
}
