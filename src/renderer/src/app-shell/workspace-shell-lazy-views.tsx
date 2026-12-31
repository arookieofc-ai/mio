import { Suspense } from 'react'
import { createPortal } from 'react-dom'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'

const SidebarChatPanel = lazy(() =>
  import('../components/sidebar/chat/SidebarChatPanel').then((module) => ({
    default: module.SidebarChatPanel
  }))
)

export function SidebarChatPanelPortal({
  host
}: {
  host: HTMLElement | null
}): React.JSX.Element | null {
  if (!host) {
    return null
  }
  return createPortal(
    <Suspense fallback={null}>
      <SidebarChatPanel />
    </Suspense>,
    host
  )
}
