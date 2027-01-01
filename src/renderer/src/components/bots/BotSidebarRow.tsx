import React, { useState } from 'react'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { HoverCardContent } from '@/components/ui/hover-card'
import { ActivityThreadHoverCardRoot } from '@/components/activity/thread-preview/activity-thread-hover-card-root'
import { WORKTREE_CARD_SURFACE_CLASS_NAME } from '@/components/sidebar/workspace-card/surface/worktree-card-surface'
import { WorktreeCardNotificationsMutedBadge } from '@/components/sidebar/workspace-card/identity/WorktreeCardNotificationsMutedBadge'
import { WorktreeTitleInlineRename } from '@/components/sidebar/workspace-card/identity/WorktreeTitleInlineRename'
import type { WorktreeStatus } from '../../../../shared/worktree/row-display/worktree-status-rollup'
import { cn } from '@/lib/class-names'
import StatusIndicator from '@/components/sidebar/workspace-card/surface/StatusIndicator'
import { getWorktreeStatusLabel } from '@/lib/workspace/activity/worktree-status'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  BotAvatarStatusBadge,
  botAvatarBadgeCutout,
  useBotAvatarBadgeSleeping
} from './bot-avatar-status-badge'
import { BotBatchContextMenuContent } from './BotBatchContextMenu'
import { BotSidebarRowMenuContent } from './BotRowContextMenu'
import type { BotSidebarRowSelection, BotSidebarSelectionEntry } from './use-bot-sidebar-selection'

/** One row of the Bots section, a bot's or a group's: picture, name and time, then its newest line. */
export type { BotSidebarRowSelection }

export type BotSidebarRowProps = {
  entryKey: string
  /** The row's picture: a bot's avatar, or a group's member faces. */
  avatar: React.ReactNode
  name: string
  /** Its home's key: the status and unread mark are the home's. */
  workspaceId: string
  hostId: ExecutionHostId
  /** The avatar shows exceptions and the row's end shows working; healthy states stay unmarked. */
  status: WorktreeStatus | null
  /** Its chat, worker or run stopped on a usage limit while the row is quiet: the corner's tooltip. */
  stopTip?: string | null
  isUnread: boolean
  isActive: boolean
  dimmed?: boolean
  /** Its host is disconnected: Rename and Mark Read/Unread are off, as the caller's items are. */
  actionsDisabled?: boolean
  /** The Bots section's reorder: this row is where a drag starts. */
  dragHandle?: boolean
  /** Set for a row that folds: whether it is unfolded. */
  expanded?: boolean
  onOpen: (event: { detail: number; target: EventTarget; repeat?: boolean }) => void
  onRename: (name: string) => Promise<void>
  beginRename?: boolean
  onBeginRenameConsumed?: () => void
  /** How long ago its newest line happened. */
  age: string | null
  /** The second line, under the name. */
  line: React.ReactNode
  /** A column after both lines at the row's right edge, such as the fold toggle's strip. Given one,
   *  it shows the row's working state; otherwise the row's end shows it. */
  trailing?: React.ReactNode
  /** What the hover card shows, rendered only while it is open. */
  hoverDetails: (keyboardFocus: boolean) => React.ReactNode
  /** Rename and Mark Read/Unread lead the menu; these follow. */
  menuItems: React.ReactNode
  menuFooter: React.ReactNode
  /** Multi-selection state and handlers from the Bots sidebar list. */
  selection?: BotSidebarRowSelection
}

export function BotSidebarRow(props: BotSidebarRowProps): React.JSX.Element {
  const {
    workspaceId,
    status,
    stopTip = null,
    isActive,
    dimmed = false,
    actionsDisabled = false,
    dragHandle = false,
    onOpen,
    beginRename = false,
    onBeginRenameConsumed,
    trailing = null,
    hoverDetails,
    selection
  } = props
  const [renameRequested, setRenameRequested] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [hoverOpen, setHoverOpen] = useState(false)
  const [keyboardFocus, setKeyboardFocus] = useState(false)
  const [batchMenuEntries, setBatchMenuEntries] = useState<
    readonly BotSidebarSelectionEntry[] | null
  >(null)
  const isMultiSelected = selection?.isMultiSelected === true
  // Working shows once, at the row's end, where every working row shows it.
  const badgeStatus = status === 'working' ? null : status
  const badge = {
    status: badgeStatus,
    sleeping: useBotAvatarBadgeSleeping(workspaceId, badgeStatus),
    stopTip
  }
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) {
          setBatchMenuEntries(null)
        }
      }}
    >
      <ContextMenuTrigger asChild>
        <div
          data-worktree-card-surface="true"
          data-worktree-card-active={isActive ? 'primary' : undefined}
          data-worktree-card-selected={(isMultiSelected && !isActive) || undefined}
          aria-selected={isMultiSelected || undefined}
          aria-expanded={props.expanded}
          data-project-group-header-drag-handle={dragHandle ? '' : undefined}
          className={cn(
            WORKTREE_CARD_SURFACE_CLASS_NAME,
            // A two-line workspace card's padding, so bots sit as tight as Projects' rows.
            // A size container: the fold strip slims down in a narrow sidebar.
            'group/bot-row @container/bot-row flex items-center pt-1.25 pb-1.25 pl-1.25',
            !isActive && 'worktree-sidebar-card-hover',
            dimmed && 'opacity-60'
          )}
          onClick={(event) => {
            if (!renaming && event.detail <= 1 && selection?.onSelectionGesture(event)) {
              return
            }
            onOpen(event)
          }}
          onContextMenuCapture={() => {
            if (!selection) {
              return
            }
            const next = selection.onContextMenuSelect()
            setBatchMenuEntries(next.length > 1 ? next : null)
          }}
          onContextMenu={() => setHoverOpen(false)}
          // The title is the row's focus stop; its rename input keeps its own keys.
          onKeyDown={(event) => {
            // The unread bell is a button of its own.
            if (event.target instanceof Element && event.target.closest('button')) {
              return
            }
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onOpen(event)
            }
          }}
        >
          {/* Exceptions sit on the picture's corner, the same in both card styles. */}
          <span className="relative mr-2 shrink-0">
            <span className="flex" style={botAvatarBadgeCutout(badge)}>
              {props.avatar}
            </span>
            <BotAvatarStatusBadge {...badge} />
          </span>
          {/* Opens on pointer rest like Activity's cards, so sweeping across rows doesn't flash them.
              The trigger runs to the row's end, fold toggle included, so the card always opens past
              the sidebar's edge as a workspace row's does. */}
          <ActivityThreadHoverCardRoot
            open={hoverOpen && !renaming}
            enabled={!renaming}
            onOpenChange={setHoverOpen}
            closeDelay={120}
            trigger={
              <div
                className="flex min-w-0 flex-1 gap-1 self-stretch"
                onFocus={(event) => setKeyboardFocus(event.target.matches(':focus-visible'))}
                onBlur={() => setKeyboardFocus(false)}
              >
                <div className="flex min-w-0 flex-1 flex-col justify-center">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <WorktreeTitleInlineRename
                      displayName={props.name}
                      showUnreadEmphasis={props.isUnread}
                      dimReadTitle
                      className="text-[13px] leading-5"
                      editingClassName="flex-1"
                      onEditingChange={(editing) => {
                        setRenaming(editing)
                        if (editing) {
                          setHoverOpen(false)
                        }
                      }}
                      onRename={props.onRename}
                      // The hover card already shows the full name.
                      titleWrapper={(title) => title}
                      beginEditing={renameRequested || beginRename}
                      onBeginEditingConsumed={() => {
                        setRenameRequested(false)
                        onBeginRenameConsumed?.()
                      }}
                    />
                    <WorktreeCardNotificationsMutedBadge worktreeId={workspaceId} />
                    {props.age ? (
                      <span className="ml-auto shrink-0 text-3xs leading-none text-muted-foreground tabular-nums">
                        {props.age}
                      </span>
                    ) : null}
                  </div>
                  {props.line}
                </div>
                {trailing ?? (status === 'working' ? <BotRowWorkingMark /> : null)}
              </div>
            }
          >
            <HoverCardContent
              side="right"
              align="start"
              sideOffset={8}
              variant="workspace-details"
              // Portal clicks still bubble to the row through React.
              onClick={(event) => event.stopPropagation()}
            >
              {hoverOpen ? hoverDetails(keyboardFocus) : null}
            </HoverCardContent>
          </ActivityThreadHoverCardRoot>
        </div>
      </ContextMenuTrigger>
      {batchMenuEntries && batchMenuEntries.length > 1 ? (
        <BotBatchContextMenuContent entries={batchMenuEntries} />
      ) : (
        <BotSidebarRowMenuContent
          entryKey={props.entryKey}
          workspaceId={workspaceId}
          hostId={props.hostId}
          isUnread={props.isUnread}
          actionsDisabled={actionsDisabled}
          onRename={() => setRenameRequested(true)}
          menuItems={props.menuItems}
          menuFooter={props.menuFooter}
        />
      )}
    </ContextMenu>
  )
}

function BotRowWorkingMark(): React.JSX.Element {
  const label = getWorktreeStatusLabel('working')
  return (
    // A chevron-wide slot follows it, so it lines up with the marks on fold rows' strips; a narrow
    // row's slimmer strip ends 2px nearer the edge, so the mark does too.
    <span
      role="img"
      aria-label={label}
      className="flex shrink-0 items-center gap-0.5 can-hover:pointer-fine:@max-[15rem]/bot-row:-mr-0.5"
    >
      <StatusIndicator status="working" showTooltip={false} aria-hidden />
      <span className="size-4" />
    </span>
  )
}
