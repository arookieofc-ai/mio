import type React from 'react'
import type { ActiveRightSidebarTab } from '../../../../../shared/ui-chrome/ui-chrome-types'
import type { CheckStatus as CoarseCheckStatus } from '../../../../../shared/github/pull-requests/pull-request-types'

export type ActivityBarCheckStatus = CoarseCheckStatus | 'cancelled'

export type ActivityBarItem = {
  id: ActiveRightSidebarTab
  pluginKey?: string
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
  title: string
  accessibleTitle?: string
  shortcut: string
  /** When true, hidden for non-git (folder-mode) repos. */
  gitOnly?: boolean
  /** When true, shown only for folder workspaces. */
  folderOnly?: boolean
  /** When true, shown only for workspaces on an SSH host or a paired server. */
  remoteHostOnly?: boolean
  /** When true, shown on a bot's page, and for a chat whose workers it lists. */
  botOnly?: boolean
  /** When true, shown only on a bot's page. */
  botPageOnly?: boolean
  /** When true, also shown on a bot's page, which hides every other panel. */
  onBotPage?: boolean
  /** Host-owned health indicator; plugin content cannot style this chrome. */
  statusIndicator?: ActivityBarCheckStatus
  /** Something new inside, such as a bot's new Up next suggestions; shown while the tab isn't open. */
  count?: number
  /** What the count means, for its label; "{{count}} new" when absent. */
  countLabel?: string
  /** In the top bar, a pill with its icon, title and count (shown even while open), as on a bot's page. */
  labeledTab?: boolean
}

export const ACTIVITY_BAR_STATUS_DOT_COLOR: Record<ActivityBarCheckStatus, string> = {
  success: 'bg-emerald-500',
  failure: 'bg-rose-500',
  pending: 'bg-amber-500',
  neutral: 'bg-muted-foreground',
  cancelled: 'bg-muted-foreground'
}

export function openKeyboardContextMenu(event: React.KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) {
    return
  }
  event.preventDefault()
  const rect = event.currentTarget.getBoundingClientRect()
  event.currentTarget.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: rect.left,
      clientY: rect.bottom
    })
  )
}
