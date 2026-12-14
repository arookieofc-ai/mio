import { useTranslate } from '@/i18n/use-translate'
import type { GitLabWorkItem } from '../../../../shared/gitlab/gitlab-types'
import { CommentCard } from './gitlab-item-dialog-parts'
import type { GitLabItemDialogState } from './use-gitlab-item-dialog-state'
import type { GitLabReviewActions } from './use-gitlab-review-actions'

type Props = {
  item: GitLabWorkItem
  state: GitLabItemDialogState
  reviewActions: GitLabReviewActions
}

export function GitLabConversation({ item, state, reviewActions }: Props) {
  const t = useTranslate()
  const { details, resolvingThreadId } = state
  if (!details) {
    return null
  }
  const isMR = item.type === 'mr'
  return (
    <section className="space-y-3 border-t border-border/40 pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        {t('auto.components.GitLabItemDialog.c996e2962c', 'Conversation')}
        {details.comments.length > 0 ? (
          <span className="rounded-full bg-muted px-1.5 text-3xs font-medium text-muted-foreground">
            {details.comments.length}
          </span>
        ) : null}
      </h3>
      {details.comments.length > 0 ? (
        details.comments.map((comment) => (
          <CommentCard
            key={comment.id}
            comment={comment}
            canResolve={isMR}
            resolving={resolvingThreadId === comment.threadId}
            onResolve={(threadId, resolved) =>
              void reviewActions.handleResolveDiscussion(threadId, resolved)
            }
          />
        ))
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('auto.components.GitLabItemDialog.85a8170279', 'No comments yet.')}
        </p>
      )}
    </section>
  )
}
