import { githubCommentImageUploadAddress } from '@/components/github/github-comment-image-upload-address'
import { ReadingTranslationToolbar } from '@/components/github/reading-translation/ReadingTranslation'
import { getGitHubMutationTarget } from '@/components/github/github-work-item-mutation-target'
import { taskSourceRuntimeTarget } from '@/lib/work-items/task-source-runtime-target'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'

import { useAppStore } from '@/store/index'
import { useRepoAssignees } from '@/lib/work-items/github/useGitHubRepoMetadata'
import {
  canUseGitHubRepoContext,
  getGitHubRepoRoutingTarget
} from '@/lib/work-items/github/github-source-runtime-context'
import { usePRBotAuthorOverrides } from '@/lib/source-control/review/pr-bot-author-overrides'
import {
  filterPRCommentsByAudience,
  getPRCommentAudienceCounts,
  type PRCommentAudienceFilter
} from '../../../../../shared/source-control/review-comments/pr-comment-audience'
import { groupPRComments } from '../../../../../shared/source-control/review-comments/pr-comment-groups'
import {
  EMPTY_TIMELINE_ITEMS,
  getPRConversationEntries
} from '../../../../../shared/source-control/review-comments/pr-conversation-entries'
import { resolveCommentReplyTarget } from '@/components/github/comment-reply-target-state'
import { runWorkItemBodyUpdate } from '@/components/github/github-work-item-edit-mutations'
import { resolvePullRequestRepo } from '@/components/github/github-work-item-identity'
import { parseGitHubItemRepository as parseOwnerRepoFromItemUrl } from '../../../../../shared/github/work-items/work-item-target'
import {
  resolveGitHubBodyDraft,
  shouldSyncGitHubBodyDraft
} from '@/components/github/github-body-draft-state'
import type { GitHubAssignableUser } from '../../../../../shared/github/pull-requests/pull-request-types'
import type { PRComment } from '../../../../../shared/github/comments/comment-types'
import type { ConversationTab as GitHubItemConversationTab } from '../../github-item-dialog/discuss-item/conversation-tab'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { buildMentionOptions } from '../mentions/options'
import { PRActionsPanel } from '../actions/panel'
import { ChecksTab } from '../checks/tab'
import { ConversationRightPanel } from './right-panel'
import { GHCommentComposer } from '../comments/composer'
import { ConversationDescription } from './description'
import { ConversationCommentsList } from './comments-list'
import { CommentComposerLoading } from './conversation-loading'
import { postConversationReply } from './reply'

export function ConversationTab({
  item,
  repoPath,
  repoId,
  sourceContext,
  body,
  bodyImageUrls,
  comments,
  timelineItems,
  files,
  headSha,
  baseSha,
  loading,
  detailsLoaded,
  checks,
  participants: detailsParticipants,
  localState,
  onStateChange,
  projectOrigin,
  onMutated,
  onChecksUpdated,
  onBodyUpdated,
  onCommentAdded,
  onReviewersRequested
}: React.ComponentProps<typeof GitHubItemConversationTab> & {
  participants: GitHubAssignableUser[]
}): React.JSX.Element {
  const t = useTranslate()
  const isPullRequest = item.type === 'pr'
  const authorLabel = item.author ?? t('auto.components.PullRequestPage.77d9388fb0', 'unknown')
  const [replyingTo, setReplyingTo] = useState<number | null>(null)
  const [commentFilter, setCommentFilter] = useState<PRCommentAudienceFilter>('all')
  const [bodyDraft, setBodyDraft] = useState(body)
  const [bodyEditing, setBodyEditing] = useState(false)
  const [bodySaving, setBodySaving] = useState(false)
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null)
  const bodyTextareaFocusFrameRef = useRef<number | null>(null)
  const canUseRepoMutationContext = canUseGitHubRepoContext(repoPath, sourceContext)
  // Why: cold read only; cached details stay on screen while a refresh runs.
  const detailsPending = loading && !detailsLoaded
  const ownerTarget = useAppStore(
    useShallow((s) => getGitHubRepoRoutingTarget(s, item.repoId ?? repoId ?? null, sourceContext))
  )
  const repoAssignees = useRepoAssignees(repoPath, item.repoId, { target: ownerTarget })
  const botAuthorOverrides = usePRBotAuthorOverrides()
  const commentCounts = useMemo(
    () => getPRCommentAudienceCounts(comments, botAuthorOverrides),
    [botAuthorOverrides, comments]
  )
  const visibleComments = useMemo(
    () => filterPRCommentsByAudience(comments, commentFilter, botAuthorOverrides),
    [botAuthorOverrides, commentFilter, comments]
  )
  const visibleCommentGroups = useMemo(() => groupPRComments(visibleComments), [visibleComments])
  const resolvedTimelineItems = timelineItems ?? EMPTY_TIMELINE_ITEMS
  const conversationEntries = useMemo(
    () => getPRConversationEntries(visibleCommentGroups, resolvedTimelineItems),
    [visibleCommentGroups, resolvedTimelineItems]
  )
  const resolvedReplyingTo = resolveCommentReplyTarget(replyingTo, visibleComments)
  const mentionOptions = useMemo(
    () =>
      buildMentionOptions({
        item,
        comments,
        participants: detailsParticipants,
        assignableUsers: repoAssignees.data
      }),
    [comments, detailsParticipants, item, repoAssignees.data]
  )

  const cancelBodyTextareaFocusFrame = useCallback((): void => {
    if (bodyTextareaFocusFrameRef.current !== null) {
      cancelAnimationFrame(bodyTextareaFocusFrameRef.current)
      bodyTextareaFocusFrameRef.current = null
    }
  }, [])

  if (resolvedReplyingTo !== replyingTo) {
    // Why: clear before paint when filters/refetches hide the reply target, so a stale composer doesn't flash for the wrong comment set.
    setReplyingTo(resolvedReplyingTo)
  }

  const resolvedBodyDraft = resolveGitHubBodyDraft(bodyDraft, body, bodyEditing)
  if (shouldSyncGitHubBodyDraft(bodyDraft, body, bodyEditing)) {
    // Why: reconcile before paint so a background body refresh while the editor is closed doesn't show a stale draft on reopen.
    setBodyDraft(resolvedBodyDraft)
  }

  useEffect(() => {
    if (!bodyEditing) {
      cancelBodyTextareaFocusFrame()
      return cancelBodyTextareaFocusFrame
    }
    cancelBodyTextareaFocusFrame()
    bodyTextareaFocusFrameRef.current = requestAnimationFrame(() => {
      bodyTextareaFocusFrameRef.current = null
      bodyTextareaRef.current?.focus()
    })
    return cancelBodyTextareaFocusFrame
  }, [bodyEditing, cancelBodyTextareaFocusFrame])

  const bodySlug = useMemo(() => parseOwnerRepoFromItemUrl(item.url), [item.url])
  const prRepo = useMemo(() => resolvePullRequestRepo(item, projectOrigin), [item, projectOrigin])
  const markdownGitHubRepo = useMemo(
    () =>
      projectOrigin
        ? { owner: projectOrigin.owner, repo: projectOrigin.repo, host: projectOrigin.host }
        : bodySlug,
    [bodySlug, projectOrigin]
  )
  const canEditBody = isPullRequest
    ? Boolean(projectOrigin || bodySlug)
    : Boolean(projectOrigin || canUseRepoMutationContext)
  const bodyChanged = resolvedBodyDraft !== body

  const handleSaveBody = useCallback(async (): Promise<void> => {
    if (bodySaving || !bodyChanged) {
      setBodyEditing(false)
      return
    }
    setBodySaving(true)
    try {
      const representation = await runWorkItemBodyUpdate({
        item,
        repoPath,
        sourceContext,
        projectOrigin,
        body: resolvedBodyDraft,
        parsedSlug: bodySlug
      })
      onBodyUpdated(resolvedBodyDraft, representation)
      setBodyEditing(false)
      toast.success(translate('auto.components.PullRequestPage.9b4190dc98', 'Description updated.'))
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : translate('auto.components.PullRequestPage.d94810f652', 'Failed to update description.')
      )
    } finally {
      setBodySaving(false)
    }
  }, [
    bodyChanged,
    resolvedBodyDraft,
    bodySaving,
    bodySlug,
    item,
    onBodyUpdated,
    projectOrigin,
    repoPath,
    sourceContext
  ])

  const handleReply = useCallback(
    async (comment: PRComment, replyBody: string): Promise<boolean> =>
      postConversationReply({
        canUseRepoMutationContext,
        item,
        repoPath,
        sourceContext,
        prRepo,
        comment,
        replyBody,
        onCommentAdded,
        onReplied: () => setReplyingTo((current) => (current === comment.id ? null : current))
      }),
    [canUseRepoMutationContext, item, onCommentAdded, prRepo, repoPath, sourceContext]
  )

  return (
    <div className="@container/conversation min-w-0">
      <div
        className={cn(
          'grid min-w-0 grid-cols-1 gap-5 px-4 py-4',
          isPullRequest && '@4xl/conversation:grid-cols-[minmax(0,1fr)_18.75rem]'
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          {detailsLoaded && <ReadingTranslationToolbar />}
          <ConversationDescription
            imageUploadAddress={() => {
              const slug = isPullRequest ? (prRepo ?? bodySlug) : markdownGitHubRepo
              return (isPullRequest || projectOrigin) && slug
                ? {
                    runtime:
                      sourceContext?.provider === 'github'
                        ? taskSourceRuntimeTarget(sourceContext)
                        : getGitHubMutationTarget(item.repoId, projectOrigin),
                    target: { kind: 'slug', ...slug, wakeWslDistro: true }
                  }
                : githubCommentImageUploadAddress({
                    repoPath: repoPath ?? '',
                    repoId: item.repoId,
                    sourceContext,
                    type: item.type,
                    prRepo: bodySlug
                  })
            }}
            authorLabel={authorLabel}
            updatedAt={item.updatedAt}
            canEditBody={canEditBody}
            loading={loading}
            detailsLoaded={detailsLoaded}
            bodyEditing={bodyEditing}
            bodySaving={bodySaving}
            bodyChanged={bodyChanged}
            body={body}
            bodyImageUrls={bodyImageUrls}
            resolvedBodyDraft={resolvedBodyDraft}
            bodyTextareaRef={bodyTextareaRef}
            mentionOptions={mentionOptions}
            markdownGitHubRepo={markdownGitHubRepo}
            onCancelEdit={() => {
              setBodyDraft(body)
              setBodyEditing(false)
            }}
            onStartEdit={() => {
              setBodyDraft(body)
              setBodyEditing(true)
            }}
            onSave={() => {
              void handleSaveBody()
            }}
            onDraftChange={setBodyDraft}
          />

          {detailsLoaded || detailsPending ? (
            <ConversationCommentsList
              itemType={item.type}
              comments={comments}
              loadingSkeleton={detailsPending}
              visibleComments={visibleComments}
              conversationEntries={conversationEntries}
              timelineItemsLength={resolvedTimelineItems.length}
              commentFilter={commentFilter}
              commentCounts={commentCounts}
              repoPath={repoPath}
              repoId={item.repoId}
              sourceContext={sourceContext}
              prNumber={item.number}
              prRepo={prRepo}
              files={files}
              headSha={headSha}
              baseSha={baseSha}
              markdownGitHubRepo={markdownGitHubRepo}
              mentionOptions={mentionOptions}
              resolvedReplyingTo={resolvedReplyingTo}
              onFilterChange={setCommentFilter}
              onToggleReply={(commentId) =>
                setReplyingTo((current) => (current === commentId ? null : commentId))
              }
              onSubmitReply={handleReply}
            />
          ) : null}

          {isPullRequest && (
            <>
              <div className="overflow-hidden rounded-lg border border-border/50 bg-card shadow-xs">
                <ChecksTab
                  item={item}
                  repoPath={repoPath}
                  repoId={item.repoId}
                  sourceContext={sourceContext}
                  headSha={headSha}
                  checks={checks}
                  loading={loading || !detailsLoaded}
                  onChecksUpdated={onChecksUpdated}
                />
              </div>
              <PRActionsPanel
                item={item}
                headSha={headSha}
                repoPath={repoPath}
                repoId={item.repoId}
                sourceContext={sourceContext}
                projectOrigin={projectOrigin}
                localState={localState}
                onStateChange={onStateChange}
                onMutated={onMutated}
              />
            </>
          )}
          {detailsPending && canUseRepoMutationContext && (
            <CommentComposerLoading className="mt-1" />
          )}
          {detailsLoaded && canUseRepoMutationContext && (
            <GHCommentComposer
              className="mt-1"
              repoPath={repoPath ?? ''}
              repoId={item.repoId}
              sourceContext={sourceContext}
              issueNumber={item.number}
              itemType={item.type}
              prRepo={prRepo}
              mentionOptions={mentionOptions}
              mentionError={repoAssignees.error}
              onCommentAdded={onCommentAdded}
            />
          )}
        </div>

        {isPullRequest && (
          <ConversationRightPanel
            item={item}
            repoPath={repoPath}
            sourceContext={sourceContext}
            projectOrigin={projectOrigin}
            loading={loading}
            onMutated={onMutated}
            onReviewersRequested={onReviewersRequested}
          />
        )}
      </div>
    </div>
  )
}
