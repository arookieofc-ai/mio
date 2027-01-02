import { translate } from '../../i18n/mobile-i18n'
import type { ProjectWorkspaceCommentActionsModel } from './use-mobile-tasks-project-workspace-comment-actions'
import { useCallback } from 'react'
import type { DetailComment } from '../mobile-tasks-provider-detail-types'
import type { GitHubProjectRow } from '../mobile-tasks-view-state-types'
import {
  projectRowGitHubRepository,
  projectRowType,
  splitRepositorySlug
} from '../item-detail/mobile-tasks-item-mapping'
import { githubProjectCommentDelete } from './mobile-task-project-board-operations'
import { githubReviewThreadResolve } from '../item-detail/mobile-task-item-comment-operations'
import {
  runProjectBoardMutation,
  sendGitHubCommentReply,
  withGitHubThreadResolved
} from '../item-detail/mobile-task-github-actions'
import { deleteDraftIfUnchanged } from '../item-detail/task-draft-rows'

export function useMobileTasksProjectThreadReplyActions(
  model: ProjectWorkspaceCommentActionsModel
) {
  const {
    activeGitHubProjectHost,
    client,
    findProjectRowRepo,
    itemReplyDrafts,
    patchOpenProjectRowDetail,
    projectEditingCommentId,
    projectMutating,
    setItemReplyDrafts,
    setProjectEditingCommentDraft,
    setProjectEditingCommentId,
    setProjectRowDetailError
  } = model
  const deleteProjectRowComment = useCallback(
    async (row: GitHubProjectRow, comment: DetailComment): Promise<void> => {
      if (!client || projectMutating) {
        return
      }
      const slug = splitRepositorySlug(row.content.repository)
      const commentId = Number(comment.id)
      if (!slug || !Number.isInteger(commentId) || commentId <= 0) {
        setProjectRowDetailError(
          translate(
            'tasks.projectBoard.commentNotDeletableOnMobile',
            'This project comment cannot be deleted from mobile.'
          )
        )
        return
      }
      const fallbackError = () =>
        translate('tasks.projectBoard.deleteCommentFailed', 'Failed to delete comment')
      await runProjectBoardMutation(model, row, fallbackError, async () => {
        const reply = await githubProjectCommentDelete.request(
          client,
          {
            owner: slug.owner,
            repo: slug.repo,
            host: activeGitHubProjectHost,
            commentId
          },
          { timeoutMs: 30_000 }
        )
        const result = githubProjectCommentDelete.interpret(reply)
        if (result.ok === false) {
          throw new Error(
            typeof result.error === 'string'
              ? result.error
              : (result.error?.message ?? fallbackError())
          )
        }
        patchOpenProjectRowDetail(row, (detail) => ({
          ...detail,
          comments: detail.comments.filter((candidate) => Number(candidate.id) !== commentId)
        }))
        if (projectEditingCommentId === String(comment.id)) {
          setProjectEditingCommentId(null)
          setProjectEditingCommentDraft('')
        }
      })
    },
    [activeGitHubProjectHost, client, projectEditingCommentId, projectMutating]
  )

  const toggleProjectGitHubReviewThread = useCallback(
    async (row: GitHubProjectRow, comment: DetailComment): Promise<void> => {
      const repo = findProjectRowRepo(row)
      if (
        !client ||
        projectMutating ||
        row.itemType !== 'PULL_REQUEST' ||
        !repo ||
        !comment.threadId
      ) {
        return
      }
      const resolve = !comment.isResolved
      await runProjectBoardMutation(
        model,
        row,
        () =>
          translate('tasks.itemActions.updateReviewThreadFailed', 'Failed to update review thread'),
        async () => {
          const reply = await githubReviewThreadResolve.request(
            client,
            {
              repo: `id:${repo.id}`,
              prRepo: projectRowGitHubRepository(row, activeGitHubProjectHost),
              threadId: comment.threadId!,
              resolve
            },
            { timeoutMs: 30_000 }
          )
          if (githubReviewThreadResolve.interpret(reply) !== true) {
            throw new Error(
              resolve
                ? translate('tasks.itemActions.resolveThreadFailed', 'Failed to resolve thread')
                : translate('tasks.itemActions.reopenThreadFailed', 'Failed to reopen thread')
            )
          }
          patchOpenProjectRowDetail(row, (detail) => ({
            ...detail,
            comments: withGitHubThreadResolved(detail.comments, comment.threadId!, resolve)
          }))
        }
      )
    },
    [activeGitHubProjectHost, client, findProjectRowRepo, projectMutating]
  )

  const replyToProjectGitHubComment = useCallback(
    async (row: GitHubProjectRow, comment: DetailComment): Promise<void> => {
      const repo = findProjectRowRepo(row)
      if (!client || projectMutating || !repo || !row.content.number) {
        return
      }
      const key = String(comment.id)
      const body = (itemReplyDrafts[key] ?? '').trim()
      if (!body) {
        return
      }
      await runProjectBoardMutation(
        model,
        row,
        () => translate('tasks.itemActions.replyFailed', 'Failed to reply'),
        async () => {
          const { comment: reply } = await sendGitHubCommentReply({
            client,
            repoId: repo.id,
            number: row.content.number!,
            prRepo: projectRowGitHubRepository(row, activeGitHubProjectHost),
            isPullRequest: row.itemType === 'PULL_REQUEST',
            issueType: projectRowType(row) ?? 'issue',
            comment,
            body
          })
          setItemReplyDrafts((current) => deleteDraftIfUnchanged(current, key, body))
          patchOpenProjectRowDetail(row, (detail) => ({
            ...detail,
            comments: [...detail.comments, reply]
          }))
        }
      )
    },
    [activeGitHubProjectHost, client, findProjectRowRepo, itemReplyDrafts, projectMutating]
  )
  return {
    ...model,
    deleteProjectRowComment,
    toggleProjectGitHubReviewThread,
    replyToProjectGitHubComment
  }
}

export type ProjectThreadReplyActionsModel = ReturnType<
  typeof useMobileTasksProjectThreadReplyActions
>
