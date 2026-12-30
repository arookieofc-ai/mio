import React from 'react'
import { FolderGit2, ListTodo, Milestone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { AgendaItem } from '../../../../shared/agenda/agenda-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { openAgendaItemInWorkspace } from './agenda-item-actions'

export function AgendaLocalTodoTimelineCard({
  item,
  repos,
  isOverdue,
  onOpenDetails
}: {
  item: AgendaItem
  repos: readonly Repo[]
  isOverdue: boolean
  onOpenDetails: (item: AgendaItem, trigger: HTMLButtonElement) => void
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <div
      className={cn(
        'w-full rounded-md border px-3 py-2 transition-colors hover:bg-accent/50',
        isOverdue ? 'border-destructive/35 bg-background' : 'border-border/80 bg-background'
      )}
    >
      <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        <ListTodo className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 truncate">
          {item.subtitle ?? t('agenda.source.local', 'Local')}
        </span>
        {isOverdue && item.dueAt ? (
          <span className="ml-auto shrink-0 font-medium tabular-nums text-destructive">
            {item.dueAt}
          </span>
        ) : null}
      </div>
      <div className="mt-0.5 flex items-start gap-2">
        <button
          type="button"
          onClick={(event) => onOpenDetails(item, event.currentTarget)}
          className="min-w-0 flex-1 text-left text-[13px] font-medium leading-snug text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {item.title}
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="xs-compact"
              onClick={() => openAgendaItemInWorkspace(item, repos)}
              className="shrink-0"
            >
              <FolderGit2 className="size-3.5" />
              <span>{t('agenda.action.createWorkspace', 'Create workspace')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {t('agenda.action.createWorkspace', 'Create workspace')}
          </TooltipContent>
        </Tooltip>
      </div>
      {item.milestone?.title ? (
        <div className="mt-1.5 flex items-center gap-1 text-2xs text-muted-foreground">
          <Milestone className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{item.milestone.title}</span>
        </div>
      ) : null}
    </div>
  )
}
