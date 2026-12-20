import React from 'react'
import { ArrowRight, ChevronDown, FolderKanban, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import type { GHEditSectionMetadata } from './gh-edit-section-metadata'
import { useTranslate } from '@/i18n/use-translate'
import { GHEditSectionAssigneesPill } from './gh-edit-section-assignees'
import { GHEditSectionLabelsPill } from './gh-edit-section-labels'

export function GHEditSectionHorizontal({
  item,
  status,
  localLabels,
  localAssignees,
  repoLabels,
  repoAssignees,
  repositoryLabelsUrl,
  attachedWorkspaceLabel,
  hasAttachedWorkspace,
  isAssigneesPending,
  isLabelsPending,
  assigneePopoverOpen,
  labelPopoverOpen,
  onAssigneeOpenChange,
  onLabelOpenChange,
  onAssigneeToggle,
  onLabelToggle,
  onOpenOrUseWorkspace,
  onUse
}: Omit<React.ComponentProps<typeof GHEditSectionMetadata>, 'layout'> & {
  item: GitHubWorkItem
  hasAttachedWorkspace: boolean
  onOpenOrUseWorkspace: () => void
  onUse: (item: GitHubWorkItem) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-2.5">
      {status}
      <GHEditSectionLabelsPill
        localLabels={localLabels}
        labelColors={item.labelColors}
        repoLabels={repoLabels}
        repositoryLabelsUrl={repositoryLabelsUrl}
        isPending={isLabelsPending}
        popoverOpen={labelPopoverOpen}
        onPopoverOpenChange={onLabelOpenChange}
        onToggle={onLabelToggle}
      />
      <GHEditSectionAssigneesPill
        localAssignees={localAssignees}
        repoAssignees={repoAssignees}
        isPending={isAssigneesPending}
        popoverOpen={assigneePopoverOpen}
        onPopoverOpenChange={onAssigneeOpenChange}
        onToggle={onAssigneeToggle}
      />
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {attachedWorkspaceLabel ? (
          <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
            <FolderKanban className="size-3 shrink-0" />
            <span className="truncate">{attachedWorkspaceLabel}</span>
          </span>
        ) : null}
        {hasAttachedWorkspace ? (
          <DropdownMenu modal={false}>
            <ButtonGroup>
              <Button
                type="button"
                size="sm"
                onClick={onOpenOrUseWorkspace}
                className="gap-2"
                aria-label={t(
                  'auto.components.GitHubItemDialog.84855fedd0',
                  'Open workspace attached to issue'
                )}
              >
                {t('auto.components.GitHubItemDialog.726db41722', 'Open workspace')}
                <ArrowRight className="size-4" />
              </Button>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon-sm"
                  aria-label={t(
                    'auto.components.GitHubItemDialog.fe6ff12dc2',
                    'More issue workspace actions'
                  )}
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </ButtonGroup>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onUse(item)}>
                <Plus className="size-4" />
                {t('auto.components.GitHubItemDialog.36182aa57f', 'Start new workspace')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={() => onUse(item)}
            className="gap-2"
            aria-label={t('auto.components.GitHubItemDialog.0ab4664a8b', 'Start workspace')}
          >
            {t('auto.components.GitHubItemDialog.0ab4664a8b', 'Start workspace')}
            <ArrowRight className="size-4" />
          </Button>
        )}
      </div>
    </div>
  )
}
