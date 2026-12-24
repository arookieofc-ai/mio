import { gitHubEmojiMarkdown } from '@/components/github/github-emoji-shortcodes'
import { githubCommentImageUploadAddress } from '@/components/github/github-comment-image-upload-address'
import React from 'react'
import { ExternalLink, MessageSquarePlus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TextTooltip, Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { ReadingTranslationBody } from '@/components/github/reading-translation/ReadingTranslation'
import { formatRelativeTime } from '@/components/github/work-item-state-presentation'
import { CommentCodeContext } from '@/components/github/CommentCodeContext'
import { CommentReactions } from '@/components/github/CommentReactions'
import { GitHubUserAvatar } from '@/components/github/github-user-avatar'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../../../shared/github/repositories/repository-identity'
import type { GitHubPRFile } from '../../../../../shared/github/pull-requests/pull-request-types'
import type { PRComment } from '../../../../../shared/github/comments/comment-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { MentionOption } from '../page-types'
import { loadPRFileContents } from '../cache/file-content'
import { CommentReplyForm } from '../comments/reply-form'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { DiffCommentContextDisclosure } from '@/components/diff-comments/DiffCommentContextDisclosure'
import { InlineDiffSuggestionBlock } from '@/components/diff-comments/InlineDiffSuggestionBlock'
import {
  parseInlineDiffSuggestions,
  suggestionBeforeLines
} from '@/components/diff-comments/inline-diff-suggestion-parser'
import { cn } from '@/lib/class-names'

export function ConversationCard({
  author,
  avatar,
  dateTime,
  timestamp,
  details,
  actions,
  flat = false,
  children
}: {
  author: string
  avatar: React.ReactNode
  dateTime: string
  timestamp: string
  details?: React.ReactNode
  actions?: React.ReactNode
  flat?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <article
      className={cn(
        '@container min-w-0 text-card-foreground',
        flat ? 'bg-card' : 'rounded-xl border border-border bg-card shadow-xs'
      )}
    >
      <header
        className={cn(
          'border-b border-border/50 px-3 py-2 @sm:px-4',
          flat ? 'bg-muted/35' : 'rounded-t-[inherit] bg-muted/60'
        )}
      >
        <div className="flex min-h-7 items-center gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            {avatar}
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 self-center wrap-anywhere">
              <span className="text-sm font-semibold">{author}</span>
              <time dateTime={dateTime} className="text-xs text-muted-foreground">
                {timestamp}
              </time>
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1 self-start">{actions}</div>}
        </div>
        {details}
      </header>
      <div className="min-w-0 p-3 text-sm leading-relaxed @sm:p-4">{children}</div>
    </article>
  )
}

export function ConversationCommentCard({
  comment,
  repoPath,
  itemType,
  repoId,
  sourceContext,
  prNumber,
  prRepo,
  files,
  headSha,
  baseSha,
  markdownGitHubRepo,
  mentionOptions,
  resolvedReplyingTo,
  onToggleReply,
  onSubmitReply,
  flat = false,
  showDiffContext = false,
  onContentResize
}: {
  comment: PRComment
  itemType: 'issue' | 'pr'
  repoPath: string | null
  repoId: string
  sourceContext?: TaskSourceContext | null
  prNumber: number
  prRepo: GitHubOwnerRepo | null
  files: GitHubPRFile[]
  headSha: string | undefined
  baseSha: string | undefined
  markdownGitHubRepo: { owner: string; repo: string; host?: string } | null
  mentionOptions: MentionOption[]
  resolvedReplyingTo: number | null
  onToggleReply: (commentId: number) => void
  onSubmitReply: (comment: PRComment, replyBody: string) => Promise<boolean>
  flat?: boolean
  showDiffContext?: boolean
  onContentResize?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const isReplying = resolvedReplyingTo === comment.id
  const replyLabel = t('auto.components.PullRequestPage.d6c6679de7', 'Reply to comment')
  const openCommentLabel = t('auto.components.PullRequestPage.0ac19bb52e', 'Open comment on GitHub')
  const bodySegments = parseInlineDiffSuggestions(comment.body)
  const context = showDiffContext ? comment.diffHunk : undefined
  const before = suggestionBeforeLines(context)

  return (
    <ConversationCard
      flat={flat}
      author={comment.author}
      avatar={
        <GitHubUserAvatar
          login={comment.author}
          avatarUrl={comment.authorAvatarUrl}
          className="size-6"
        />
      }
      dateTime={comment.createdAt}
      timestamp={formatRelativeTime(comment.createdAt, intlLocale)}
      details={
        (comment.path || comment.isResolved) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 ps-8">
            {comment.path && (
              <TextTooltip text={comment.path}>
                <span className="min-w-0 font-mono text-2xs wrap-anywhere text-muted-foreground">
                  {comment.path.split('/').pop()}
                  {comment.line
                    ? t('auto.components.PullRequestPage.34b9f7c264', ':L{{value0}}', {
                        value0: comment.line
                      })
                    : ''}
                </span>
              </TextTooltip>
            )}
            {comment.isResolved && (
              <Badge variant="outline">
                {t('auto.components.PullRequestPage.76b2a0ac5b', 'resolved')}
              </Badge>
            )}
          </div>
        )
      }
      actions={
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted-disclosure"
                size="icon-toolbar"
                onClick={() => onToggleReply(comment.id)}
                aria-label={replyLabel}
                aria-expanded={isReplying}
              >
                <MessageSquarePlus aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {replyLabel}
            </TooltipContent>
          </Tooltip>
          {comment.url && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="icon-toolbar"
                  onClick={(event) => openAppHttpLink(comment.url, { event })}
                  aria-label={openCommentLabel}
                >
                  <ExternalLink aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {openCommentLabel}
              </TooltipContent>
            </Tooltip>
          )}
        </>
      }
    >
      {context && (
        <DiffCommentContextDisclosure
          context={context}
          label={t('diffComments.context.diffLines', 'Commented diff lines')}
          onOpenChange={onContentResize}
        />
      )}
      <CommentCodeContext
        comment={comment}
        repoPath={repoPath}
        repoId={repoId}
        sourceContext={sourceContext}
        prNumber={prNumber}
        prRepo={prRepo}
        files={files}
        headSha={headSha}
        baseSha={baseSha}
        loadPRFileContents={loadPRFileContents}
      />
      {bodySegments.map((segment) =>
        segment.kind === 'markdown' ? (
          <ReadingTranslationBody
            key={segment.id}
            source={segment.text}
            render={(markdown) => (
              <CommentMarkdown
                extension={gitHubEmojiMarkdown}
                content={markdown}
                bodyImageUrls={comment.bodyImageUrls}
                variant="document"
                githubRepo={markdownGitHubRepo}
                className="[&_a]:[word-break:normal]"
              />
            )}
          />
        ) : (
          <InlineDiffSuggestionBlock
            key={segment.id}
            suggestion={segment.suggestion}
            before={before}
            onLayoutChange={onContentResize}
          />
        )
      )}
      <CommentReactions reactions={comment.reactions} />
      {isReplying && (
        <CommentReplyForm
          imageUploadAddress={githubCommentImageUploadAddress({
            repoPath: repoPath ?? '',
            repoId,
            sourceContext,
            type: itemType,
            prRepo
          })}
          className="mt-3"
          placeholder={
            comment.path
              ? t('auto.components.PullRequestPage.408e634fbb', 'Reply in this review thread')
              : t('auto.components.PullRequestPage.31a7b202f2', 'Reply to @{{value0}}', {
                  value0: comment.author
                })
          }
          mentionOptions={mentionOptions}
          onCancel={() => onToggleReply(comment.id)}
          onSubmit={(replyBody) => onSubmitReply(comment, replyBody)}
        />
      )}
    </ConversationCard>
  )
}
