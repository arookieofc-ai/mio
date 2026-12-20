import { useId, type ReactNode } from 'react'
import {
  ArrowRight,
  CircleCheck,
  CircleDot,
  Ellipsis,
  ExternalLink,
  Files,
  FolderKanban,
  GitPullRequest,
  MessageSquare,
  Plus,
  UserRound,
  UsersRound,
  type LucideIcon
} from 'lucide-react'
import { getReviewStateIcon } from '@/components/github/review-state-presentation'
import { GitHubLabelChip } from '@/components/github/github-label-chip'
import RepoBadgeLabel from '@/components/repo/RepoBadgeLabel'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { TextTooltip, Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { cn } from '@/lib/class-names'
import { findGithubWorkItemWorkspaceAttachment } from '@/lib/work-items/github/github-work-item-workspace-attachment'
import { getTaskPageRepoSourceContext } from '@/lib/work-items/task-repo-source-context'
import { getWorkItemRepo } from '@/lib/work-items/work-item-repo-row'
import { getWorktreeAttachmentLabel } from '@/lib/workspace/display/worktree-attachment-label'
import { getTranslatedExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { isDefaultGitHubHost } from '../../../../../../shared/github/repositories/repository-identity-key'
import { getGitHubLabelColor } from '../../../../../../shared/github/work-items/label-colors'
import { resolveGitHubWorkItemTarget } from '../../../../../../shared/github/work-items/work-item-target'
import type { GitHubWorkItem } from '../../../../../../shared/github/work-items/work-item-types'
import { formatPRDelta } from '../../task-page-pr-delta-summary'
import { formatRelativeTime } from '../../task-page-source-context'
import type { TaskPageComposerActionsModel } from '../../use-task-page-composer-actions'
import { GHStatusCell } from '../issue-status/StatusCell'
import { PRChecksCell } from '../pull-requests/ChecksCell'
import { PRMergeCell } from '../pull-requests/MergeCell'
import { PRReviewCell } from '../pull-requests/ReviewCell'
import { GHAssigneesCell } from './AssigneesCell'
import { TaskPageGitHubBlockedBadge } from './task-page-github-blocked-badge'
import {
  getTaskPageGitHubPRIconTone,
  getTaskPageGitHubWorkItemStateLabel
} from './task-page-github-work-item-status'

const PULL_REQUEST_STATE_ICONS = {
  open: GitPullRequest,
  draft: getReviewStateIcon('draft') ?? GitPullRequest,
  merged: getReviewStateIcon('merged') ?? GitPullRequest,
  closed: getReviewStateIcon('closed') ?? GitPullRequest
}

type GitHubRowsModel = Pick<
  TaskPageComposerActionsModel,
  | 'allWorktrees'
  | 'ensurePRChecksLoaded'
  | 'filteredWorkItems'
  | 'githubWorkItemMutation'
  | 'handleOpenOrUseGitHubWorkItem'
  | 'handleUseWorkItem'
  | 'hostLabelById'
  | 'openGitHubDetailPage'
  | 'repos'
  | 'selectedRepos'
  | 'showGitHubTaskSkeletons'
>

export function TaskPageGitHubRows({
  model
}: {
  model: GitHubRowsModel
}): React.JSX.Element | null {
  if (model.showGitHubTaskSkeletons || model.filteredWorkItems.length === 0) {
    return null
  }
  const showLocalHost =
    model.selectedRepos.some((repo) => getRepoExecutionHostId(repo) !== 'local') ||
    model.filteredWorkItems.some((item) => item.repoHostId && item.repoHostId !== 'local')

  return (
    <ul role="list" className="divide-y divide-border/40">
      {model.filteredWorkItems.map((item) => (
        <GitHubTaskRow
          key={`${item.repoId}:${item.repoHostId ?? ''}:${item.id}`}
          item={item}
          model={model}
          showLocalHost={showLocalHost}
        />
      ))}
    </ul>
  )
}

function GitHubTaskRow({
  item,
  model,
  showLocalHost
}: {
  item: GitHubWorkItem
  model: GitHubRowsModel
  showLocalHost: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const id = useId()
  const repo = getWorkItemRepo(model.repos, item) ?? null
  const sourceContext = getTaskPageRepoSourceContext(repo, 'github')
  const hostId = item.repoHostId ?? sourceContext?.hostId
  const hostLabel =
    hostId && (showLocalHost || hostId !== 'local')
      ? (model.hostLabelById.get(hostId) ?? getTranslatedExecutionHostLabel(hostId, t))
      : null
  const githubRepo = resolveGitHubWorkItemTarget(item)?.repository
  const githubHost = isDefaultGitHubHost(githubRepo?.host) ? null : githubRepo?.host
  const repoName =
    repo?.displayName ?? (githubRepo ? `${githubRepo.owner}/${githubRepo.repo}` : null)
  const attachedWorkspace = findGithubWorkItemWorkspaceAttachment(
    model.allWorktrees,
    item.repoId,
    item.type,
    item.number,
    item.url
  )
  const attachedWorkspaceLabel = attachedWorkspace && getWorktreeAttachmentLabel(attachedWorkspace)
  const isPR = item.type === 'pr'
  const prDelta = isPR ? formatPRDelta(item, t) : null
  const stateLabel = getTaskPageGitHubWorkItemStateLabel(item, t)
  const StateIcon = isPR
    ? PULL_REQUEST_STATE_ICONS[item.state]
    : item.state === 'closed'
      ? CircleCheck
      : CircleDot
  const stateTone = isPR
    ? getTaskPageGitHubPRIconTone(item)
    : item.state === 'closed'
      ? 'text-muted-foreground'
      : 'text-status-success'
  const itemNumber = isPR
    ? t('auto.components.TaskPage.pullRequestNumber', 'Pull request #{{number}}', {
        number: item.number
      })
    : t('auto.components.TaskPage.issueNumber', 'Issue #{{number}}', { number: item.number })
  const workspaceAction = attachedWorkspace
    ? isPR
      ? t('auto.components.TaskPage.7753652524', 'Resume')
      : t('auto.components.TaskPage.606a85c774', 'Open')
    : t('auto.components.TaskPage.7d08e8be0f', 'Start')
  const workspaceActionLabel = isPR
    ? attachedWorkspace
      ? t('auto.components.TaskPage.67d881244c', 'Resume workspace attached to PR')
      : t('auto.components.TaskPage.e4b29c5bcf', 'Start workspace from PR')
    : attachedWorkspace
      ? t('auto.components.TaskPage.2193a99ec1', 'Open workspace attached to issue')
      : t('auto.components.TaskPage.e104fa3d3d', 'Start workspace from issue')
  const moreActionsLabel = isPR
    ? t('auto.components.TaskPage.7deb9e59a5', 'More PR actions')
    : t('auto.components.TaskPage.66ae7330f6', 'More actions')
  const commentCount = item.commentCount ?? 0
  const managementProps = {
    item,
    repo,
    sourceContext,
    workItemMutation: model.githubWorkItemMutation
  }

  return (
    <li className="relative isolate flex min-h-14 min-w-0 flex-wrap items-start gap-x-4 gap-y-1.5 rail-page-row-gutter py-2.5 transition-colors hover:bg-accent">
      <button
        type="button"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-details`}
        onClick={() => model.openGitHubDetailPage(item)}
        className="group/github-task-open grid min-w-0 flex-[1_1_18rem] cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5 text-start outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
      >
        <TextTooltip text={stateLabel}>
          <span className="relative z-10 mt-0.5" aria-hidden="true">
            <StateIcon className={cn('size-4', stateTone)} />
          </span>
        </TextTooltip>
        <span className="relative z-10 block min-w-0">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span id={`${id}-title`} className="contents">
              <span className="max-w-full text-sm leading-5 font-semibold wrap-anywhere text-foreground underline-offset-2 group-hover/github-task-open:underline">
                {item.title}
              </span>
              <TaskPageGitHubBlockedBadge item={item} />
            </span>
            {item.labels.map((label) => (
              <GitHubLabelChip
                key={label}
                name={label}
                color={getGitHubLabelColor(item.labelColors, label)}
                className="min-h-3.5 max-w-full wrap-anywhere whitespace-normal"
              />
            ))}
          </span>
          <span
            id={`${id}-details`}
            className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
          >
            <span className="font-mono" aria-hidden="true">
              #{item.number}
            </span>
            <span className="sr-only">
              {itemNumber}, {stateLabel}
            </span>
            <span className="min-w-0 wrap-anywhere">
              {item.author ?? t('auto.components.TaskPage.6430594b18', 'unknown author')}
            </span>
            <TextTooltip text={new Date(item.updatedAt).toLocaleString(intlLocale)}>
              <time dateTime={item.updatedAt}>
                {t('auto.components.TaskPage.githubRowUpdated', 'Updated {{time}}', {
                  time: formatRelativeTime(item.updatedAt)
                })}
              </time>
            </TextTooltip>
            {repo && model.selectedRepos.length > 1 ? (
              <RepoBadgeLabel
                name={repo.displayName}
                color={repo.badgeColor}
                repo={repo}
                className="max-w-full [&>span:last-child]:wrap-anywhere [&>span:last-child]:whitespace-normal"
              />
            ) : repoName ? (
              <span className="min-w-0 wrap-anywhere">{repoName}</span>
            ) : null}
            {githubHost ? <span className="min-w-0 wrap-anywhere">{githubHost}</span> : null}
            {hostLabel ? <span className="min-w-0 wrap-anywhere">{hostLabel}</span> : null}
            {prDelta ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Files aria-hidden="true" className="size-3 shrink-0" />
                <span className="wrap-anywhere">{prDelta}</span>
              </span>
            ) : null}
            {attachedWorkspaceLabel ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <FolderKanban aria-hidden="true" className="size-3 shrink-0" />
                <span className="wrap-anywhere">{attachedWorkspaceLabel}</span>
              </span>
            ) : null}
            {item.labels.length > 0 ? (
              <span className="sr-only">{item.labels.join(', ')}</span>
            ) : null}
          </span>
        </span>
      </button>

      <div className="pointer-events-none relative z-10 ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1 [&_button]:pointer-events-auto">
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 [&_button]:min-h-6 [&_button]:min-w-6 [&_button]:cursor-pointer [&_button]:focus-visible:outline-2 [&_button]:focus-visible:outline-ring pointer-coarse:[&_button]:min-h-9 pointer-coarse:[&_button]:min-w-9">
          {isPR ? (
            <>
              <GitHubTaskPeopleControl icon={UsersRound}>
                <PRReviewCell {...managementProps} />
              </GitHubTaskPeopleControl>
              <PRChecksCell
                item={item}
                onOpen={() => model.openGitHubDetailPage(item, 'checks')}
                onLoadChecks={() => model.ensurePRChecksLoaded(item)}
              />
              <PRMergeCell {...managementProps} />
            </>
          ) : (
            <>
              <GitHubTaskPeopleControl icon={UserRound}>
                <GHAssigneesCell {...managementProps} />
              </GitHubTaskPeopleControl>
              <GHStatusCell {...managementProps} />
            </>
          )}
        </div>
        {commentCount > 0 ? (
          <Button
            type="button"
            variant="ghost-on-accent-inset"
            size="xs"
            className="pointer-coarse:h-9"
            aria-label={t('auto.components.TaskPage.githubRowComments', '{{count}} comments', {
              count: commentCount,
              defaultValue_one: '{{count}} comment'
            })}
            onClick={() => model.openGitHubDetailPage(item, 'conversation')}
          >
            <MessageSquare aria-hidden="true" />
            <span className="tabular-nums">{commentCount}</span>
          </Button>
        ) : null}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant={attachedWorkspace ? 'secondary' : 'outline-on-accent'}
            size="xs"
            data-contextual-tour-target="tasks-start-workspace"
            className="pointer-coarse:h-9"
            aria-label={workspaceActionLabel}
            onClick={() => model.handleOpenOrUseGitHubWorkItem(item)}
          >
            {workspaceAction}
            <ArrowRight aria-hidden="true" />
          </Button>
          <DropdownMenu modal={false}>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost-on-accent-inset"
                    size="icon-xs"
                    className="pointer-coarse:size-9"
                    aria-label={moreActionsLabel}
                  >
                    <Ellipsis aria-hidden="true" className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {moreActionsLabel}
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end">
              {attachedWorkspace ? (
                <DropdownMenuItem onSelect={() => model.handleUseWorkItem(item)}>
                  <Plus aria-hidden="true" />
                  {t('auto.components.TaskPage.b6329379ca', 'Start new workspace')}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={() => openAppHttpLink(item.url)}>
                <ExternalLink aria-hidden="true" />
                {t('auto.components.TaskPage.c1d1600362', 'Open in browser')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </li>
  )
}

function GitHubTaskPeopleControl({
  icon: Icon,
  children
}: {
  icon: LucideIcon
  children: ReactNode
}): React.JSX.Element {
  return (
    <span className="relative flex max-w-full items-center [&>button]:ps-5 [&>button]:pe-1.5">
      <Icon aria-hidden="true" className="absolute start-1.5 size-3 text-muted-foreground" />
      {children}
    </span>
  )
}
