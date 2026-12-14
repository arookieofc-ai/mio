import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useMountedRef } from '@/hooks/useMountedRef'
import { translate } from '@/i18n/i18n'
import { codeHostErrorText } from '@/lib/source-control/remote/code-host-error-copy'
import {
  getCommentBodySubmitState,
  hasBoundedCommentBodyText
} from '@/lib/source-control/review/comments/comment-body-submit-state'
import type { PRComment } from '../../../../shared/github/comments/comment-types'
import { addIssueCommentForRepo } from './github-work-item-comment-mutations'
import { useGitHubImagePending } from './use-github-image-uploads'

type CommentSurface = 'issue-dialog' | 'pull-request-page'
type CommentTarget = Parameters<typeof addIssueCommentForRepo>[0]

async function submitComment(
  target: CommentTarget,
  lifecycle: {
    mountedRef: { readonly current: boolean }
    onCommentAdded: (comment: PRComment) => void
    onSubmitted: () => void
    onFinished: () => void
    failureMessage: () => string
  }
): Promise<void> {
  const { mountedRef, onCommentAdded, onSubmitted, onFinished, failureMessage } = lifecycle
  try {
    const result = await addIssueCommentForRepo(target)
    if (result.ok) {
      onCommentAdded(result.comment)
    }
    if (!mountedRef.current) {
      return
    }
    if (result.ok) {
      onSubmitted()
    } else {
      toast.error(codeHostErrorText(result) ?? failureMessage())
    }
  } catch (error) {
    if (mountedRef.current) {
      toast.error(error instanceof Error ? error.message : failureMessage())
    }
  } finally {
    if (mountedRef.current) {
      onFinished()
    }
  }
}

export function useGitHubCommentSubmission({
  surface,
  repoPath,
  repoId,
  sourceContext,
  issueNumber,
  itemType,
  prRepo,
  onCommentAdded,
  onSubmitted
}: Pick<CommentTarget, 'repoPath' | 'sourceContext' | 'prRepo'> & {
  surface: CommentSurface
  repoId?: string | null
  issueNumber: number
  itemType: NonNullable<CommentTarget['type']>
  onCommentAdded: (comment: PRComment) => void
  onSubmitted: () => void
}) {
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const submitInFlightRef = useRef(false)
  const images = useGitHubImagePending()
  const mountedRef = useMountedRef()
  const { pendingRef } = images

  const handleSubmit = useCallback(async () => {
    if (submitInFlightRef.current || submitting || pendingRef.current) {
      return
    }
    const bodyState = getCommentBodySubmitState(body)
    if (bodyState.status === 'empty') {
      return
    }
    if (bodyState.status === 'too-large-leading-whitespace') {
      toast.error(
        surface === 'issue-dialog'
          ? translate(
              'auto.components.GitHubItemDialog.commentTooLarge',
              'Comment is too large to submit safely.'
            )
          : translate(
              'auto.components.PullRequestPage.commentTooLarge',
              'Comment is too large to submit safely.'
            )
      )
      return
    }
    const failureMessage = () =>
      surface === 'issue-dialog'
        ? translate('auto.components.GitHubItemDialog.082515176a', 'Failed to add comment')
        : translate('auto.components.PullRequestPage.1208347ac0', 'Failed to add comment')
    submitInFlightRef.current = true
    setSubmitting(true)
    await submitComment(
      {
        repoPath,
        repoId: repoId ?? undefined,
        sourceContext,
        number: issueNumber,
        body: bodyState.body,
        type: itemType,
        prRepo
      },
      {
        mountedRef,
        onCommentAdded,
        onSubmitted: () => {
          setBody((current) => (current === body ? '' : current))
          onSubmitted()
        },
        onFinished: () => {
          submitInFlightRef.current = false
          setSubmitting(false)
        },
        failureMessage
      }
    )
  }, [
    body,
    submitting,
    pendingRef,
    mountedRef,
    repoPath,
    repoId,
    sourceContext,
    issueNumber,
    itemType,
    prRepo,
    onCommentAdded,
    onSubmitted,
    surface
  ])

  return {
    body,
    setBody,
    submitting,
    images,
    handleSubmit,
    canSubmitComment: hasBoundedCommentBodyText(body)
  }
}
