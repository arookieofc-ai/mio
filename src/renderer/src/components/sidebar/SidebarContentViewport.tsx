import type { ReactNode } from 'react'
import { useDndContext } from '@dnd-kit/core'

/** Scroll fixed section minima in short windows while the bottom toolbar stays reachable. */
export function SidebarContentViewport({
  children,
  hidden = false,
  header
}: {
  children: ReactNode
  hidden?: boolean
  header?: ReactNode
}): React.JSX.Element {
  const { active } = useDndContext()
  const viewport = (
    <div
      data-sidebar-content-viewport=""
      hidden={hidden}
      className="worktree-sidebar-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto [overflow-anchor:none]"
      style={active ? { scrollbarColor: 'transparent transparent' } : undefined}
    >
      {children}
    </div>
  )
  if (!header) {
    return viewport
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col" hidden={hidden}>
      <div
        className="shrink-0 border-b border-worktree-sidebar-border bg-worktree-sidebar"
        data-sidebar-navigation-shell=""
      >
        {header}
      </div>
      {viewport}
    </div>
  )
}
