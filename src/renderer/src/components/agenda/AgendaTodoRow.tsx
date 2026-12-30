import React, { useState } from 'react'
import {
  BellOff,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  Github,
  Gitlab,
  ListTodo,
  Loader2,
  Milestone,
  MoreHorizontal,
  RotateCcw,
  Trash2
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { formatUiRelativeTimeFromDate } from '@/i18n/relative-time-format'
import { cn } from '@/lib/class-names'
import type { AgendaItem, AgendaSnoozePreset } from '../../../../shared/agenda/agenda-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import {
  canCompleteAgendaItem,
  completeAgendaItem,
  openAgendaItemInBrowser,
  openAgendaItemInTasks,
  openAgendaItemInWorkspace,
  removeLocalAgendaTodo
} from './agenda-item-actions'

function SourceIcon({ source }: { source: AgendaItem['source'] }): React.JSX.Element {
  if (source === 'github') {
    return <Github className="size-3.5 text-muted-foreground" aria-hidden />
  }
  if (source === 'gitlab') {
    return <Gitlab className="size-3.5 text-muted-foreground" aria-hidden />
  }
  return <ListTodo className="size-3.5 text-muted-foreground" aria-hidden />
}

function kindLabel(item: AgendaItem, t: ReturnType<typeof useTranslate>): string | null {
  switch (item.kind) {
    case 'review':
      return t('agenda.kind.review', 'Review')
    case 'pr':
      return t('agenda.kind.pr', 'PR')
    case 'mr':
      return t('agenda.kind.mr', 'MR')
    case 'issue':
      return t('agenda.kind.issue', 'Issue')
    case 'todo':
      return t('agenda.kind.gitlabTodo', 'GitLab Todo')
    case 'notification':
      return t('agenda.kind.notification', 'Notification')
    case 'local_task':
      return item.meta.provider === 'local' && item.meta.priority === 'high'
        ? t('agenda.priority.high', 'High')
        : null
    case 'event':
      return null
  }
}

async function runCompleteAgendaItem(
  item: AgendaItem,
  repos: readonly Repo[],
  onRemoteRemoved: (itemId: string, source: 'github' | 'gitlab') => void,
  setBusy: React.Dispatch<React.SetStateAction<boolean>>
): Promise<void> {
  setBusy(true)
  try {
    await completeAgendaItem({ item, repos, onRemoteRemoved })
  } finally {
    setBusy(false)
  }
}

export function AgendaTodoRow({
  item,
  repos,
  isOverdue,
  isSnoozed,
  onSnooze,
  onUnsnooze,
  onRemoteRemoved,
  onOpenLocalTodoDetails
}: {
  item: AgendaItem
  repos: readonly Repo[]
  isOverdue: boolean
  isSnoozed: boolean
  onSnooze: (item: AgendaItem, preset: AgendaSnoozePreset) => void
  onUnsnooze: (item: AgendaItem) => void
  onRemoteRemoved: (itemId: string, source: 'github' | 'gitlab') => void
  onOpenLocalTodoDetails: (item: AgendaItem, trigger: HTMLButtonElement) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const completable = canCompleteAgendaItem(item)
  const badgeText = kindLabel(item, t)
  const hasTasksDetail =
    (item.meta.provider === 'github' && Boolean(item.meta.workItem)) ||
    (item.meta.provider === 'gitlab' && Boolean(item.meta.workItem))

  const handleComplete = (): void => {
    if (!completable || busy) {
      return
    }
    void runCompleteAgendaItem(item, repos, onRemoteRemoved, setBusy)
  }

  return (
    <div
      data-agenda-row={item.id}
      className={cn(
        'group flex items-center gap-2.5 border-b border-border/60 px-(--rail-page-gutter) py-2 transition-colors hover:bg-accent/60 focus-within:bg-accent/50',
        item.completed && 'opacity-65'
      )}
    >
      <div className="flex shrink-0 items-center">
        {completable ? (
          <button
            type="button"
            disabled={busy}
            onClick={handleComplete}
            aria-label={
              item.completed
                ? t('agenda.action.markIncomplete', 'Mark as incomplete')
                : t('agenda.action.markDone', 'Mark as done')
            }
            className="flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : item.completed ? (
              <CheckCircle2 className="size-4 text-foreground" />
            ) : (
              <Circle className="size-4" />
            )}
          </button>
        ) : (
          <span className="flex size-5 items-center justify-center text-muted-foreground">
            {item.kind === 'pr' || item.kind === 'mr' || item.kind === 'review' ? (
              <GitPullRequest className="size-3.5" aria-hidden />
            ) : (
              <SourceIcon source={item.source} />
            )}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(event) => {
              if (item.meta.provider === 'local') {
                onOpenLocalTodoDetails(item, event.currentTarget)
              } else if (hasTasksDetail) {
                openAgendaItemInTasks(item, repos)
              } else if (item.url) {
                openAgendaItemInBrowser(item, event)
              } else {
                openAgendaItemInWorkspace(item, repos)
              }
            }}
            className={cn(
              'min-w-0 truncate rounded-sm text-left text-[13px] font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              item.completed && 'line-through text-muted-foreground'
            )}
          >
            {item.title}
          </button>
          {badgeText ? (
            <Badge variant={item.kind === 'review' || item.urgent ? 'secondary' : 'referenceLabel'}>
              {badgeText}
            </Badge>
          ) : null}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <SourceIcon source={item.source} />
            <span className="truncate max-w-60">
              {item.subtitle ??
                (item.source === 'local'
                  ? t('agenda.source.local', 'Local')
                  : item.source.toUpperCase())}
            </span>
          </span>
          {item.milestone?.title ? (
            <span className="inline-flex items-center gap-1 truncate max-w-44">
              <Milestone className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{item.milestone.title}</span>
            </span>
          ) : null}
          {item.dueAt ? (
            <span
              className={cn(
                'inline-flex items-center gap-1 tabular-nums',
                isOverdue && !item.completed && 'font-medium text-destructive'
              )}
            >
              <Clock className="size-3" aria-hidden />
              {item.dueAt}
            </span>
          ) : null}
          {!item.dueAt && item.updatedAt ? (
            <span className="tabular-nums">{formatUiRelativeTimeFromDate(item.updatedAt)}</span>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost-inset"
              size="xs-compact"
              onClick={() => openAgendaItemInWorkspace(item, repos)}
              aria-label={t('agenda.action.createWorkspace', 'Create workspace')}
            >
              <FolderGit2 className="size-3.5" />
              <span>{t('agenda.action.createWorkspace', 'Create workspace')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {t('agenda.action.createWorkspace', 'Create workspace')}
          </TooltipContent>
        </Tooltip>

        {item.url ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-inset"
                size="icon-xs"
                onClick={(event) => openAgendaItemInBrowser(item, event)}
                aria-label={t('agenda.action.openExternal', 'Open in browser')}
              >
                <ExternalLink className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {t('agenda.action.openExternal', 'Open in browser')}
            </TooltipContent>
          </Tooltip>
        ) : null}

        {isSnoozed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-inset"
                size="icon-xs"
                onClick={() => onUnsnooze(item)}
                aria-label={t('agenda.action.unsnooze', 'Unsnooze')}
              >
                <RotateCcw className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {t('agenda.action.unsnooze', 'Unsnooze')}
            </TooltipContent>
          </Tooltip>
        ) : !item.completed ? (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost-inset"
                    size="icon-xs"
                    aria-label={t('agenda.action.snooze', 'Snooze')}
                  >
                    <BellOff className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {t('agenda.action.snooze', 'Snooze')}
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onSnooze(item, 'later_today')}>
                {t('agenda.snooze.laterToday', 'Later today (+3h)')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onSnooze(item, 'tomorrow')}>
                {t('agenda.snooze.tomorrow', 'Tomorrow 9:00')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onSnooze(item, 'next_week')}>
                {t('agenda.snooze.nextWeek', 'Next Monday 9:00')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        {hasTasksDetail || item.meta.provider === 'local' ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost-inset"
                size="icon-xs"
                aria-label={t('agenda.action.moreActions', 'More actions')}
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {hasTasksDetail ? (
                <DropdownMenuItem onSelect={() => openAgendaItemInTasks(item, repos)}>
                  {t('agenda.action.openInTasks', 'Open details in Tasks')}
                </DropdownMenuItem>
              ) : null}
              {item.meta.provider === 'local' ? (
                <>
                  {hasTasksDetail ? <DropdownMenuSeparator /> : null}
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => {
                      if (item.meta.provider === 'local') {
                        removeLocalAgendaTodo(item.meta.localId)
                      }
                    }}
                  >
                    <Trash2 className="mr-1.5 size-3.5" />
                    {t('common.delete', 'Delete')}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  )
}
