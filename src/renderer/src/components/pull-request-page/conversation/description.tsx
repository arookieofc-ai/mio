import { gitHubEmojiMarkdown } from '@/components/github/github-emoji-shortcodes'
import { useGitHubImagePending } from '@/components/github/use-github-image-uploads'
import type { GitHubImageUploadAddress } from '@/components/github/github-image-upload'
import React from 'react'
import { Check, LoaderCircle, Pencil, X } from 'lucide-react'
import { GitHubUserAvatar } from '@/components/github/github-user-avatar'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { ReadingTranslationBody } from '@/components/github/reading-translation/ReadingTranslation'
import { isScreenSubmitShortcut } from '@/lib/keyboard/screen-submit-shortcut'
import { formatRelativeTime } from '@/components/github/work-item-state-presentation'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { MentionOption } from '../page-types'
import { MentionTextarea } from '../mentions/textarea'
import { ConversationCard } from './comment-card'
import { DescriptionBodyLoading } from './conversation-loading'

export function ConversationDescription({
  imageUploadAddress,
  authorLabel,
  updatedAt,
  canEditBody,
  loading,
  detailsLoaded,
  bodyEditing,
  bodySaving,
  bodyChanged,
  body,
  bodyImageUrls,
  resolvedBodyDraft,
  bodyTextareaRef,
  mentionOptions,
  markdownGitHubRepo,
  onCancelEdit,
  onStartEdit,
  onSave,
  onDraftChange
}: {
  imageUploadAddress?: GitHubImageUploadAddress | (() => GitHubImageUploadAddress)
  authorLabel: string
  updatedAt: string
  canEditBody: boolean
  loading: boolean
  detailsLoaded: boolean
  bodyEditing: boolean
  bodySaving: boolean
  bodyChanged: boolean
  body: string
  bodyImageUrls?: Record<string, string>
  resolvedBodyDraft: string
  bodyTextareaRef: React.RefObject<HTMLTextAreaElement | null>
  mentionOptions: MentionOption[]
  markdownGitHubRepo: { owner: string; repo: string; host?: string } | null
  onCancelEdit: () => void
  onStartEdit: () => void
  onSave: () => void
  onDraftChange: (value: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const images = useGitHubImagePending()
  const showEditActions = canEditBody && !loading && detailsLoaded
  const editLabel = t('auto.components.PullRequestPage.da9aaa8bcf', 'Edit description')
  const save = () => {
    if (!images.pendingRef.current) {
      onSave()
    }
  }
  return (
    <ConversationCard
      author={authorLabel}
      avatar={<GitHubUserAvatar login="" name={authorLabel} className="size-6" />}
      dateTime={updatedAt}
      timestamp={t('auto.components.PullRequestPage.updatedRelativeTime', 'updated {{time}}', {
        time: formatRelativeTime(updatedAt, intlLocale)
      })}
      actions={
        showEditActions && !bodyEditing ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-toolbar"
                onClick={onStartEdit}
                aria-label={editLabel}
              >
                <Pencil aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {editLabel}
            </TooltipContent>
          </Tooltip>
        ) : canEditBody && loading && !detailsLoaded ? (
          // Why: holds the edit button's slot so the header does not reflow when the details land.
          <span aria-hidden="true" className="size-7" />
        ) : null
      }
    >
      {loading && !detailsLoaded ? (
        <DescriptionBodyLoading />
      ) : bodyEditing ? (
        <>
          <MentionTextarea
            imageUpload={{
              address: imageUploadAddress,
              onPending: images.onPending,
              enabled: !bodySaving
            }}
            textareaRef={bodyTextareaRef}
            value={resolvedBodyDraft}
            onValueChange={onDraftChange}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !bodySaving) {
                event.preventDefault()
                onCancelEdit()
                return
              }
              if (isScreenSubmitShortcut(event) && !bodySaving && bodyChanged) {
                event.preventDefault()
                save()
              }
            }}
            placeholder={t('auto.components.PullRequestPage.778683ec84', 'Description')}
            rows={12}
            mentionOptions={mentionOptions}
            wrapperClassName="flex min-h-64 w-full items-stretch"
            className="scrollbar-sleek block min-h-64 w-full resize-y rounded-md border border-input bg-background px-3 py-2 font-mono text-[13px] leading-5 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          {showEditActions && (
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={bodySaving}
                onClick={onCancelEdit}
              >
                <X aria-hidden="true" />
                {t('auto.components.PullRequestPage.6591b1fa82', 'Cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={bodySaving || !bodyChanged || images.pending}
                onClick={save}
              >
                {bodySaving ? (
                  <LoaderCircle
                    aria-hidden="true"
                    className="animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <Check aria-hidden="true" />
                )}
                {t('auto.components.PullRequestPage.4a337ac05f', 'Save')}
              </Button>
            </div>
          )}
        </>
      ) : !detailsLoaded ? (
        // Why: no read is running or owed (e.g. no repo route), so nothing confirms the description is empty.
        <span className="text-muted-foreground">
          {t(
            'auto.components.sidebar.worktreeCardPrDisplay.prDetailsUnavailable',
            'PR details unavailable'
          )}
        </span>
      ) : body.trim() ? (
        <ReadingTranslationBody
          source={body}
          render={(markdown) => (
            <CommentMarkdown
              extension={gitHubEmojiMarkdown}
              content={markdown}
              bodyImageUrls={bodyImageUrls}
              variant="document"
              githubRepo={markdownGitHubRepo}
              className="[&_a]:[word-break:normal]"
            />
          )}
        />
      ) : (
        <span className="italic text-muted-foreground">
          {t('auto.components.PullRequestPage.c8ea6c7c4c', 'No description provided.')}
        </span>
      )}
    </ConversationCard>
  )
}
