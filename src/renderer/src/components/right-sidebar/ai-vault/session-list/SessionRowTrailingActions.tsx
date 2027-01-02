import { useState } from 'react'
import type React from 'react'
import {
  ChevronDown,
  LocateFixed,
  MessageSquarePlus,
  MoreHorizontal,
  PanelTopOpen,
  Play
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import {
  CLOSE_ALL_CONTEXT_MENUS_EVENT,
  useCloseAllContextMenus
} from '@/lib/overlay-interaction/close-all-context-menus'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import './ai-vault-session-filters'
import { agentLabel } from '../../../../../../shared/ai-vault/session-display/ai-vault-session-filters'
import { useTranslate } from '@/i18n/use-translate'
import { SessionActionMenuItems } from './AiVaultSessionActionMenuItems'
import './ai-vault-session-worktree'
import { aiVaultWorktreeJumpTooltip } from './ai-vault-session-worktree-affordances'
import type { AiVaultSessionWorktreeInfo } from '../../../../../../shared/ai-vault/session-display/ai-vault-session-worktree'

// Collapse hover actions so the prompt keeps full width until hover/focus; touch actions stay visible.
const HOVER_ACTION_GROUP_BASE = 'flex items-center gap-1 transition-[max-width,margin,opacity]'

const HOVER_ACTION_GROUP_COLLAPSED =
  'can-hover:max-w-0 can-hover:-ml-1 can-hover:overflow-hidden can-hover:opacity-0 [@media(hover:none)]:opacity-100'

const HOVER_ACTION_GROUP_REVEALED =
  'group-hover/session-row:max-w-none group-hover/session-row:ml-0 group-hover/session-row:overflow-visible group-hover/session-row:opacity-100 group-focus-within/session-row:max-w-none group-focus-within/session-row:ml-0 group-focus-within/session-row:overflow-visible group-focus-within/session-row:opacity-100'

const HOVER_ACTION_GROUP_CLASS = `${HOVER_ACTION_GROUP_BASE} ${HOVER_ACTION_GROUP_COLLAPSED} ${HOVER_ACTION_GROUP_REVEALED}`

export function SessionRowTrailingActions({
  session,
  detailsExpanded,
  detailsId,
  detailsTooltip,
  resumeHidden = false,
  worktreeInfo,
  onToggleDetails,
  onRequestDelete,
  actionsHidden = false,
  ...actions
}: Omit<
  React.ComponentProps<typeof SessionActionMenuItems>,
  'menuKind' | 'jumpWorkspaceId' | 'onDelete'
> & {
  session: AiVaultSession
  detailsExpanded: boolean
  detailsId: string
  detailsTooltip: string
  worktreeInfo: AiVaultSessionWorktreeInfo | null
  onToggleDetails: () => void
  /** Passed through to the overflow menu only; the resting row keeps its two-icon budget. */
  onResumeInNewChat?: () => void
  onRequestDelete?: () => void
  /** Only the details toggle shows. */
  actionsHidden?: boolean
}) {
  const {
    resumeDisabled,
    resumeLabel,
    onJumpToOriginalPane,
    showJumpToWorktree,
    onJumpToWorktree,
    onResume,
    onContinueInNewSession
  } = actions
  const t = useTranslate()
  const jumpToWorktreeTooltip = aiVaultWorktreeJumpTooltip(worktreeInfo, t)
  const [menuOpen, setMenuOpen] = useState(false)

  useCloseAllContextMenus(setMenuOpen, menuOpen)

  const handleMenuOpenChange = (open: boolean): void => {
    if (open) {
      window.dispatchEvent(new Event(CLOSE_ALL_CONTEXT_MENUS_EVENT))
    }
    setMenuOpen(open)
  }

  return (
    <div
      className="flex shrink-0 items-center gap-1"
      data-ai-vault-session-actions="true"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {actionsHidden ? null : (
        <div className={HOVER_ACTION_GROUP_CLASS}>
          {onJumpToOriginalPane ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t(
                    'auto.components.right.sidebar.AiVaultSessionRow.jumpToOriginalPane',
                    'Jump to Original Pane'
                  )}
                  draggable={false}
                  onClick={(event) => {
                    event.stopPropagation()
                    onJumpToOriginalPane()
                  }}
                  data-testid="ai-vault-session-jump-original-pane"
                  className="can-hover:pointer-events-none group-hover/session-row:pointer-events-auto group-focus-within/session-row:pointer-events-auto focus-visible:pointer-events-auto"
                >
                  <LocateFixed className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {t(
                  'auto.components.right.sidebar.AiVaultSessionRow.jumpToOriginalPane',
                  'Jump to Original Pane'
                )}
              </TooltipContent>
            </Tooltip>
          ) : null}
          {showJumpToWorktree ? (
            <Tooltip>
              <WorktreeJumpTooltipTrigger
                disabled={!onJumpToWorktree}
                ariaLabel={jumpToWorktreeTooltip}
                onJumpToWorktree={onJumpToWorktree}
              />
              <TooltipContent side="top" sideOffset={4}>
                {jumpToWorktreeTooltip}
              </TooltipContent>
            </Tooltip>
          ) : null}
          {!resumeHidden ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={resumeLabel}
                  disabled={resumeDisabled}
                  draggable={false}
                  onClick={(event) => {
                    event.stopPropagation()
                    onResume()
                  }}
                  data-testid="ai-vault-session-resume"
                  // Gate hover hit targets with visibility while keeping touch controls tappable.
                  className="can-hover:pointer-events-none group-hover/session-row:pointer-events-auto group-focus-within/session-row:pointer-events-auto focus-visible:pointer-events-auto"
                >
                  <Play className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {resumeLabel}
              </TooltipContent>
            </Tooltip>
          ) : null}
          {onContinueInNewSession ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t(
                    'components.agentSessionContinuation.handOffToAnotherAgent',
                    'Hand off to agent'
                  )}
                  draggable={false}
                  onClick={(event) => {
                    event.stopPropagation()
                    onContinueInNewSession()
                  }}
                  data-testid="ai-vault-session-continue-in-new-session"
                  className="can-hover:pointer-events-none group-hover/session-row:pointer-events-auto group-focus-within/session-row:pointer-events-auto focus-visible:pointer-events-auto"
                >
                  <MessageSquarePlus className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {t(
                  'components.agentSessionContinuation.handOffToAnotherAgent',
                  'Hand off to agent'
                )}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t(
              'auto.components.right.sidebar.AiVaultSessionRow.toggleSessionDetails',
              '{{value0}} session details',
              { value0: agentLabel(session.agent) }
            )}
            aria-expanded={detailsExpanded}
            aria-controls={detailsId}
            draggable={false}
            onClick={(event) => {
              event.stopPropagation()
              onToggleDetails()
            }}
            data-testid="ai-vault-session-toggle-details"
          >
            <ChevronDown
              className={cn('size-3.5 transition-transform', detailsExpanded && 'rotate-180')}
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {detailsTooltip}
        </TooltipContent>
      </Tooltip>
      {actionsHidden ? null : (
        <DropdownMenu open={menuOpen} onOpenChange={handleMenuOpenChange}>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t(
                    'auto.components.right.sidebar.AiVaultSessionRow.moreSessionActions',
                    'More Session Actions'
                  )}
                  draggable={false}
                  data-testid="ai-vault-session-more-actions"
                  onClick={(event) => event.stopPropagation()}
                >
                  <MoreHorizontal className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {t('auto.components.right.sidebar.AiVaultSessionRow.moreActions', 'More Actions')}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            <SessionActionMenuItems
              {...actions}
              resumeHidden={resumeHidden}
              jumpWorkspaceId={worktreeInfo?.worktreeId}
              onDelete={onRequestDelete}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

function WorktreeJumpTooltipTrigger({
  disabled,
  ariaLabel,
  onJumpToWorktree
}: {
  disabled: boolean
  ariaLabel: string
  onJumpToWorktree?: () => void
}): React.JSX.Element {
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={ariaLabel}
      disabled={disabled}
      draggable={false}
      onClick={(event) => {
        event.stopPropagation()
        onJumpToWorktree?.()
      }}
      data-testid="ai-vault-session-jump-worktree"
      className={cn(
        !disabled &&
          'can-hover:pointer-events-none group-hover/session-row:pointer-events-auto group-focus-within/session-row:pointer-events-auto focus-visible:pointer-events-auto'
      )}
    >
      <PanelTopOpen className="size-3.5" />
    </Button>
  )

  if (!disabled) {
    return <TooltipTrigger asChild>{button}</TooltipTrigger>
  }

  return (
    <TooltipTrigger asChild>
      <span
        className="inline-flex can-hover:pointer-events-none group-hover/session-row:pointer-events-auto group-focus-within/session-row:pointer-events-auto"
        onClick={(event) => event.stopPropagation()}
      >
        {button}
      </span>
    </TooltipTrigger>
  )
}
