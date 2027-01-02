import React from 'react'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Copy,
  ExternalLink,
  FolderKanban,
  Plus
} from 'lucide-react'
import { Trans } from 'react-i18next'
import { CopyTextButton } from '@/components/clipboard/CopyTextButton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { GitHubUserAvatar } from '@/components/github/github-user-avatar'
import { parseGitHubItemRepository as parseOwnerRepoFromItemUrl } from '../../../../../shared/github/work-items/work-item-target'
import { formatRelativeTime, getStateLabel } from '@/components/github/work-item-state-presentation'
import { cn } from '@/lib/class-names'
import { i18n } from '@/i18n/i18n'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import { getTaskPageGitHubPRIconTone } from '@/components/github/github-work-item-status'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../../../shared/github/repositories/repository-identity'
import type { GitHubWorkItemProjectOrigin } from '@/components/github/github-work-item-identity'
import { PullRequestTitleEditor } from './title-editor'

const branchClassName =
  'inline-block min-w-0 max-w-full wrap-anywhere rounded-md bg-muted px-1.5 py-0.5 align-middle font-mono text-xs text-foreground'

export function PullRequestPageHeader({
  workItem,
  displayWorkItem,
  backLabel,
  onClose,
  linkCopied,
  setLinkCopyButtonRef,
  onCopyLink,
  hasAttachedWorkspace,
  attachedWorkspaceLabel,
  localState,
  Icon,
  onOpenOrUsePR,
  onUseWorkItem,
  repoPath,
  repoId,
  sourceContext,
  projectOrigin,
  prRepo,
  canEditTitle,
  onMutated
}: {
  workItem: GitHubWorkItem
  displayWorkItem: GitHubWorkItem | null
  backLabel: string
  onClose: () => void
  linkCopied: boolean
  setLinkCopyButtonRef: (node: HTMLButtonElement | null) => void
  onCopyLink: () => void
  hasAttachedWorkspace: boolean
  attachedWorkspaceLabel: string | null
  localState: GitHubWorkItem['state']
  Icon: React.ComponentType<{ className?: string }>
  onOpenOrUsePR: () => void
  onUseWorkItem: () => void
  repoPath: string | null
  repoId: string | null
  sourceContext?: TaskSourceContext | null
  projectOrigin?: GitHubWorkItemProjectOrigin
  prRepo: GitHubOwnerRepo | null
  canEditTitle: boolean
  onMutated: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const ownerRepo = parseOwnerRepoFromItemUrl(workItem.url)
  const headBranch = displayWorkItem?.branchName || workItem.branchName
  const baseBranch = displayWorkItem?.baseRefName || workItem.baseRefName
  const authorLogin = displayWorkItem?.author ?? workItem.author
  const stateBadgeItem = { ...workItem, state: localState }
  const copyLinkLabel = t('auto.components.PullRequestPage.347034903a', 'Copy GitHub link')
  const author = (
    <span className="font-semibold text-foreground">
      {authorLogin ?? t('auto.components.PullRequestPage.77d9388fb0', 'unknown')}
    </span>
  )

  return (
    <header className="@container/pr-header shrink-0">
      <div className="border-b border-border/60 bg-muted/30 px-4 py-2 @sm/pr-header:px-6">
        <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <Button
            type="button"
            variant="ghost-muted"
            size="toolbar"
            onClick={onClose}
            className="-ml-2 min-w-0 max-w-full shrink"
            aria-label={backLabel}
          >
            <ChevronLeft aria-hidden />
            <span className="truncate">{backLabel}</span>
          </Button>
          {ownerRepo ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <span aria-hidden>·</span>
              <span className="wrap-anywhere">
                {ownerRepo.owner}
                <span className="mx-0.5">/</span>
                <span className="font-medium text-foreground">{ownerRepo.repo}</span>
              </span>
            </span>
          ) : null}
        </div>
      </div>

      <div className="border-b border-border/60 px-4 py-4 @sm/pr-header:px-6">
        <PullRequestTitleEditor
          itemId={workItem.id}
          number={workItem.number}
          title={displayWorkItem?.title ?? workItem.title}
          canEdit={canEditTitle}
          repoPath={repoPath}
          repoId={repoId}
          sourceContext={sourceContext}
          projectOrigin={projectOrigin}
          prRepo={prRepo}
          onMutated={onMutated}
        >
          <Button
            type="button"
            variant="outline"
            size="toolbar"
            className="h-auto min-h-7 min-w-0 shrink whitespace-normal"
            onClick={(event) => openAppHttpLink(workItem.url, { event })}
          >
            {t('auto.components.PullRequestPage.8ecda455a0', 'Open on GitHub')}
            <ExternalLink className="size-3.5" aria-hidden />
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                ref={setLinkCopyButtonRef}
                type="button"
                variant="ghost-muted"
                size="icon-toolbar"
                onClick={onCopyLink}
                aria-label={copyLinkLabel}
              >
                {linkCopied ? (
                  <Check className="text-status-success" aria-hidden />
                ) : (
                  <Copy aria-hidden />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {linkCopied
                ? t('auto.components.PullRequestPage.3b6886b2ee', 'Copied')
                : copyLinkLabel}
            </TooltipContent>
          </Tooltip>
        </PullRequestTitleEditor>

        <div className="mt-3 flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <Badge variant="outline" className="min-h-6">
            <Icon className={cn('size-3.5', getTaskPageGitHubPRIconTone(stateBadgeItem))} />
            {getStateLabel(stateBadgeItem, t)}
          </Badge>
          <div className="min-w-0 flex-[1_1_14rem] wrap-anywhere leading-6">
            {authorLogin ? (
              <GitHubUserAvatar
                login={authorLogin}
                avatarUrl={displayWorkItem?.authorAvatarUrl ?? workItem.authorAvatarUrl}
                className="me-1.5 inline-flex size-4 align-middle"
              />
            ) : null}
            {workItem.type === 'pr' ? (
              <Trans
                i18n={i18n}
                defaults={
                  localState === 'merged'
                    ? t(
                        'auto.components.PullRequestPage.mergeCompleted',
                        'Changes by <author/> were merged into <base/> from <head/>'
                      )
                    : t(
                        'auto.components.PullRequestPage.mergeProposed',
                        '<author/> wants to merge into <base/> from <head/>'
                      )
                }
                components={{
                  author,
                  base: baseBranch ? (
                    <code className={branchClassName}>{baseBranch}</code>
                  ) : (
                    <span>{t('auto.components.PullRequestPage.c44b70352b', 'base branch')}</span>
                  ),
                  head: headBranch ? (
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1 align-middle">
                      <code className={branchClassName}>{headBranch}</code>
                      <CopyTextButton
                        text={headBranch}
                        label={t(
                          'auto.components.PullRequestPage.copyHeadBranch',
                          'Copy head branch name'
                        )}
                      />
                    </span>
                  ) : (
                    <span>{t('auto.components.PullRequestPage.00b7b82329', 'head branch')}</span>
                  )
                }}
              />
            ) : (
              author
            )}
          </div>
        </div>

        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5">
          <div className="flex min-w-0 flex-[1_1_12rem] flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>
              {t('auto.components.PullRequestPage.updatedRelativeTime', 'updated {{time}}', {
                time: formatRelativeTime(
                  displayWorkItem?.updatedAt ?? workItem.updatedAt,
                  intlLocale
                )
              })}
            </span>
            {attachedWorkspaceLabel ? (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <FolderKanban className="size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 wrap-anywhere">{attachedWorkspaceLabel}</span>
              </span>
            ) : null}
          </div>
          <DropdownMenu modal={false}>
            <ButtonGroup className="min-w-0 max-w-full">
              <Button
                type="button"
                variant="outline"
                size="toolbar"
                onClick={onOpenOrUsePR}
                className="h-auto min-h-7 min-w-0 shrink whitespace-normal"
                aria-label={
                  hasAttachedWorkspace
                    ? t(
                        'auto.components.PullRequestPage.a459866967',
                        'Resume workspace attached to PR'
                      )
                    : t('auto.components.PullRequestPage.25690a3855', 'Start workspace from PR')
                }
              >
                {hasAttachedWorkspace
                  ? t('auto.components.PullRequestPage.c9e7094a7b', 'Resume workspace')
                  : t('auto.components.PullRequestPage.71a3c0f9d2', 'Start workspace')}
              </Button>
              {hasAttachedWorkspace ? (
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-toolbar"
                    className="h-auto min-h-7"
                    aria-label={t(
                      'auto.components.PullRequestPage.57c13a5aa4',
                      'More PR workspace actions'
                    )}
                  >
                    <ChevronDown className="size-3.5" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
              ) : null}
            </ButtonGroup>
            {hasAttachedWorkspace ? (
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onUseWorkItem}>
                  <Plus aria-hidden />
                  {t('auto.components.PullRequestPage.1a2570e18e', 'Start new workspace')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            ) : null}
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
