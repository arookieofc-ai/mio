import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { ExternalLink, LoaderCircle, RefreshCw, Send, X, ChevronLeft } from 'lucide-react'
import * as VisuallyHidden from 'radix-ui/visually-hidden'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle
} from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslate } from '@/i18n/use-translate'
import { hasBoundedCommentBodyText } from '@/lib/source-control/review/comments/comment-body-submit-state'
import { isScreenSubmitShortcut } from '@/lib/keyboard/screen-submit-shortcut'
import type { GitLabWorkItem } from '../../../../shared/gitlab/gitlab-types'
import { normalizeGitLabLabels, StateBadge } from './gitlab-item-dialog-parts'
import { GitLabConversation } from './gitlab-conversation'
import { GitLabDescription } from './gitlab-description'
import { GitLabFilesTab } from './gitlab-files-tab'
import { GitLabPipelineTab } from './gitlab-pipeline-tab'
import type { GitLabDetailsEditing } from './use-gitlab-details-editing'
import type { GitLabItemDialogState } from './use-gitlab-item-dialog-state'
import type { GitLabPipelineActions } from './use-gitlab-pipeline-actions'
import type { GitLabPrimaryActions } from './use-gitlab-primary-actions'
import type { GitLabReviewActions } from './use-gitlab-review-actions'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { formatRelativeTime } from '@/components/github/work-item-state-presentation'

type Props = {
  item: GitLabWorkItem | null
  onClose: () => void
  onCreateWorkspace?: (item: GitLabWorkItem) => void
  state: GitLabItemDialogState
  detailsEditing: GitLabDetailsEditing
  pipelineActions: GitLabPipelineActions
  primaryActions: GitLabPrimaryActions
  reviewActions: GitLabReviewActions
  handleRefresh: () => void
  updateCommentDraft: (value: string) => void
}

const CONTENT_SCROLL_CLASS = 'min-h-0 flex-1 overflow-y-auto px-5 py-4 scrollbar-sleek'

function gitLabRepositoryLabel(url: string): string | null {
  try {
    const parsed = new URL(url)
    const projectPath = parsed.pathname.split('/-/')[0]?.replace(/^\//, '')
    return projectPath ? `${parsed.host}/${projectPath}` : parsed.host
  } catch {
    return null
  }
}

export function GitLabItemDialogView({
  item,
  onClose,
  onCreateWorkspace,
  state,
  detailsEditing,
  pipelineActions,
  primaryActions,
  reviewActions,
  handleRefresh,
  updateCommentDraft
}: Props) {
  const t = useTranslate()
  const { actionInFlight, commentDraft, commentSubmitting, details, error, loading } = state
  const prefix = item?.type === 'mr' ? '!' : '#'
  const isMR = item?.type === 'mr'
  // Why: details belong to this item (reset on switch) and a reread after a write is newer than the list row.
  const visibleState = details?.item.state ?? item?.state
  const canClose = isMR && visibleState === 'opened'
  const canReopen = isMR && visibleState === 'closed'
  const canMerge = isMR && visibleState === 'opened'
  const visibleTitle = details?.item.title || item?.title || ''
  const visibleLabels = normalizeGitLabLabels(details?.item.labels ?? item?.labels ?? [])
  const canSubmitComment = hasBoundedCommentBodyText(commentDraft)
  const repositoryLabel = item ? gitLabRepositoryLabel(item.url) : null
  // Why: a failed reread keeps the loaded content; the error replaces nothing and the write owns its feedback.
  const detailsError =
    error && !details ? (
      <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>
    ) : null
  const overview = item ? (
    <div className="space-y-4">
      <GitLabDescription
        item={item}
        state={state}
        detailsEditing={detailsEditing}
        reviewActions={reviewActions}
      />
      <GitLabConversation item={item} state={state} reviewActions={reviewActions} />
    </div>
  ) : null

  return (
    <Sheet open={item !== null} onOpenChange={(open) => !open && onClose()}>
      {/* Why: the sheet's absolute default close control would overlap this header's actions. */}
      <SheetContent
        side="right"
        showCloseButton={false}
        className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl"
      >
        <VisuallyHidden.Root>
          <SheetTitle>
            {item ? visibleTitle : t('auto.components.GitLabItemDialog.3a051b8ade', 'Work item')}
          </SheetTitle>
          <SheetDescription>
            {t('auto.components.GitLabItemDialog.30c97083c2', 'GitLab work item detail')}
          </SheetDescription>
        </VisuallyHidden.Root>

        {item ? (
          <>
            <header className="@container/gitlab-header flex-none border-b border-border bg-background">
              <div className="flex items-center gap-3 border-b border-border bg-muted/30 px-4 py-2 @lg/gitlab-header:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
                  <Button
                    type="button"
                    variant="ghost-muted"
                    size="toolbar"
                    onClick={onClose}
                    className="-ml-2 min-w-0 shrink"
                    aria-label={t('auto.components.GitLabItemDialog.a199eb364b', 'Close')}
                  >
                    <ChevronLeft aria-hidden="true" />
                    <span className="truncate">
                      {t('auto.components.TaskPage.backToGitHubList', 'GitHub list')}
                    </span>
                  </Button>
                  {repositoryLabel ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{repositoryLabel}</span>
                    </>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1 text-muted-foreground">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={loading}
                    onClick={handleRefresh}
                    aria-label={t('auto.components.GitLabItemDialog.b3c156dd51', 'Refresh')}
                  >
                    {loading ? (
                      <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />
                    ) : (
                      <RefreshCw aria-hidden="true" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={(event) => openAppHttpLink(item.url, { event })}
                    aria-label={t('auto.components.GitLabItemDialog.f2e64d1c20', 'Open in GitLab')}
                  >
                    <ExternalLink aria-hidden="true" />
                  </Button>
                  <SheetClose asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('auto.components.GitLabItemDialog.a199eb364b', 'Close')}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </SheetClose>
                </div>
              </div>

              <div className="grid items-start gap-x-6 gap-y-3 px-4 py-4 @lg/gitlab-header:px-6 @2xl/gitlab-header:grid-cols-[minmax(0,1fr)_auto]">
                <h1 className="min-w-0 wrap-anywhere text-2xl leading-tight font-semibold @2xl/gitlab-header:text-3xl">
                  {visibleTitle}{' '}
                  <span className="font-normal whitespace-nowrap text-muted-foreground">
                    {prefix}
                    {item.number}
                  </span>
                </h1>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                  <StateBadge state={visibleState ?? item.state} />
                  <span className="min-w-0 wrap-anywhere">
                    {item.author ?? t('auto.components.GitHubItemDialog.773ff70035', 'unknown')} ·{' '}
                    {t('auto.components.GitHubItemDialog.updatedRelativeTime', 'updated {{time}}', {
                      time: formatRelativeTime(details?.item.updatedAt ?? item.updatedAt)
                    })}
                  </span>
                </div>
                {visibleLabels.length > 0 ? (
                  <div className="flex min-w-0 flex-wrap items-center gap-1 @2xl/gitlab-header:col-start-2 @2xl/gitlab-header:row-start-2 @2xl/gitlab-header:justify-end">
                    {visibleLabels.map((label) => (
                      <span
                        key={label}
                        className="rounded-full border border-border/50 bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </header>

            {isMR ? (
              <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col">
                <TabsList className="mx-5 mt-3 self-start">
                  <TabsTrigger value="overview">
                    {t('auto.components.GitLabItemDialog.overview', 'Overview')}
                  </TabsTrigger>
                  <TabsTrigger value="files">
                    {t('auto.components.GitLabItemDialog.be3d291837', 'Files')}
                    {details?.files?.length ? (
                      <span className="ml-1.5 rounded-full bg-muted px-1.5 text-[10px] font-medium">
                        {details.files.length}
                      </span>
                    ) : null}
                  </TabsTrigger>
                  <TabsTrigger value="pipeline">
                    {t('auto.components.GitLabItemDialog.02cbe2de44', 'Pipeline')}
                    {details?.pipelineJobs?.length ? (
                      <span className="ml-1.5 rounded-full bg-muted px-1.5 text-[10px] font-medium">
                        {details.pipelineJobs.length}
                      </span>
                    ) : null}
                  </TabsTrigger>
                </TabsList>
                <div className={CONTENT_SCROLL_CLASS}>
                  {detailsError}
                  <TabsContent value="overview" className="mt-0">
                    {overview}
                  </TabsContent>
                  <GitLabFilesTab item={item} state={state} reviewActions={reviewActions} />
                  <GitLabPipelineTab item={item} state={state} pipelineActions={pipelineActions} />
                </div>
              </Tabs>
            ) : (
              <div className={CONTENT_SCROLL_CLASS}>
                {detailsError}
                {overview}
              </div>
            )}

            <footer className="flex-none space-y-3 border-t border-border/40 px-5 py-3">
              <div className="flex items-end gap-2">
                <ImeTextarea
                  value={commentDraft}
                  onChange={(event) => updateCommentDraft(event.target.value)}
                  placeholder={t(
                    'auto.components.GitLabItemDialog.c08e1d5a57',
                    'Comment on {{value0}}{{value1}}…',
                    { value0: prefix, value1: item.number }
                  )}
                  rows={2}
                  disabled={commentSubmitting}
                  className="min-h-9 w-full resize-none rounded-md border border-input bg-transparent px-2.5 py-1.5 text-sm shadow-xs focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/50"
                  onKeyDown={(event) => {
                    // Textarea submit is local behavior rather than a configurable app command.
                    if (isScreenSubmitShortcut(event) && canSubmitComment && !commentSubmitting) {
                      event.preventDefault()
                      void primaryActions.handleSubmitComment()
                    }
                  }}
                />
                <Button
                  size="sm"
                  disabled={!canSubmitComment || commentSubmitting}
                  onClick={() => void primaryActions.handleSubmitComment()}
                  className="shrink-0 gap-1.5"
                >
                  {commentSubmitting ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : (
                    <Send className="size-3.5" />
                  )}
                  {t('auto.components.GitLabItemDialog.84012fa8fb', 'Comment')}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={(event) => openAppHttpLink(item.url, { event })}
                  className="gap-1.5"
                >
                  <ExternalLink className="size-3.5" />
                  {t('auto.components.GitLabItemDialog.f2e64d1c20', 'Open in GitLab')}
                </Button>
                <div className="flex items-center gap-2">
                  {onCreateWorkspace ? (
                    <Button variant="outline" size="sm" onClick={() => onCreateWorkspace(item)}>
                      {t('auto.components.GitLabItemDialog.131865e231', 'Create workspace')}
                    </Button>
                  ) : null}
                  {canMerge ? (
                    <Button
                      size="sm"
                      disabled={actionInFlight !== null}
                      onClick={() => void primaryActions.handleMerge()}
                    >
                      {actionInFlight === 'merge' ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : null}
                      {t('auto.components.GitLabItemDialog.16b3412570', 'Merge')}
                    </Button>
                  ) : null}
                  {canClose ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={actionInFlight !== null}
                      onClick={() => void primaryActions.handleClose()}
                    >
                      {actionInFlight === 'close' ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : null}
                      {t('auto.components.GitLabItemDialog.a199eb364b', 'Close')}
                    </Button>
                  ) : null}
                  {canReopen ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={actionInFlight !== null}
                      onClick={() => void primaryActions.handleReopen()}
                    >
                      {actionInFlight === 'reopen' ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : null}
                      {t('auto.components.GitLabItemDialog.65e784c1f1', 'Reopen')}
                    </Button>
                  ) : null}
                </div>
              </div>
            </footer>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
