import { useAppStore } from '@/store/index'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { SIDEBAR_CHAT_MAX_WIDTH, SIDEBAR_CHAT_MIN_WIDTH } from '@/app-shell/sidebar-chat-dock'
import { setSidebarLiveWidth } from './sidebar-live-width'

const WORKSPACE_LIST_MIN_WIDTH = 220
const WORKSPACE_LIST_MAX_WIDTH = 500

export function useSidebarPanelResize({
  sidebarOpen,
  chatPanelSelected,
  side
}: {
  sidebarOpen: boolean
  chatPanelSelected: boolean
  side: 'left' | 'right'
}) {
  const sidebarWidth = useAppStore((s) => s.sidebarWidth)
  const setSidebarWidth = useAppStore((s) => s.setSidebarWidth)
  const sidebarChatWidth = useAppStore((s) => s.sidebarChatWidth)
  const setSidebarChatWidth = useAppStore((s) => s.setSidebarChatWidth)
  return useSidebarResize<HTMLDivElement>({
    isOpen: sidebarOpen,
    width: chatPanelSelected ? sidebarChatWidth : sidebarWidth,
    minWidth: chatPanelSelected ? SIDEBAR_CHAT_MIN_WIDTH : WORKSPACE_LIST_MIN_WIDTH,
    maxWidth: chatPanelSelected ? SIDEBAR_CHAT_MAX_WIDTH : WORKSPACE_LIST_MAX_WIDTH,
    measureMaxSize: chatPanelSelected
      ? () =>
          Math.max(
            SIDEBAR_CHAT_MIN_WIDTH,
            Math.min(SIDEBAR_CHAT_MAX_WIDTH, Math.floor(window.innerWidth * 0.55))
          )
      : undefined,
    deltaSign: side === 'left' ? 1 : -1,
    setWidth: chatPanelSelected ? setSidebarChatWidth : setSidebarWidth,
    onDraftWidthChange: setSidebarLiveWidth
  })
}
