import { translate } from '../../i18n/mobile-i18n'
import { triggerError, triggerSuccess } from '../../platform/haptics/haptics'
import { githubTaskKey, requireGitHubTaskTarget } from './github-task-identity'
import type { GithubCheckFileActionsModel } from './use-mobile-tasks-github-check-file-actions'
import { useCallback } from 'react'
import {
  githubPullRequestMerge,
  gitlabMergeRequestMerge,
  linearIssueUpdate
} from './mobile-task-item-state-operations'
import type { DetailComment, LinearState } from '../mobile-tasks-provider-detail-types'
import type { HostedReviewMergeMethod, TaskItem } from '../mobile-tasks-project-workspace-types'
import { commentAuthor, isGitHubPrMergeBlocked } from './mobile-tasks-item-comments'
import { createLinearTask } from './mobile-tasks-item-mapping'
import { sendGitHubCommentReply } from './mobile-task-github-actions'
import {
  type CommentDraftSlot,
  isCommentSendUnconfirmed,
  useMobileTaskCommentSendOutcome
} from './use-mobile-task-comment-send-outcome'
import { deleteDraftIfUnchanged } from './task-draft-rows'

export type useMobileTasksGithubReplyMergeActionsInput = Pick<
  GithubCheckFileActionsModel,
  | 'claimPublication'
  | 'actionItem'
  | 'detailPayload'
  | 'client'
  | 'itemReplyDrafts'
  | 'captureTaskListRefresh'
  | 'requestDetailRefresh'
  | 'setActionItem'
  | 'setDetailPayload'
  | 'setError'
  | 'setItemReplyDrafts'
  | 'setItems'
  | 'tryBeginMutation'
  | 'taskUiReady'
>

export function useMobileTasksGithubReplyMergeActions<
  Model extends useMobileTasksGithubReplyMergeActionsInput
>(model: Model) {
  const {
    claimPublication,
    client,
    detailPayload,
    itemReplyDrafts,
    captureTaskListRefresh,
    setActionItem,
    setDetailPayload,
    setError,
    setItemReplyDrafts,
    setItems,
    tryBeginMutation,
    taskUiReady
  } = model
  const {
    commentSendNotice,
    beginCommentSend,
    holdUnconfirmedCommentSend,
    refreshIfReopened,
    noteCommentNotSent
  } = useMobileTaskCommentSendOutcome(model)
  const replyToGitHubComment = useCallback(
    async (
      item: Extract<TaskItem, { provider: 'github' }>,
      comment: DetailComment
    ): Promise<void> => {
      if (!client) {
        return
      }
      const key = String(comment.id)
      const body = (itemReplyDrafts[key] ?? '').trim()
      if (!body) {
        return
      }
      const finish = tryBeginMutation()
      if (!finish) {
        return
      }
      setError('')
      const send = beginCommentSend(item)
      const isCurrent = claimPublication(item)
      const slot: CommentDraftSlot = `reply:${key}`
      const clearDraft = () =>
        setItemReplyDrafts((current) => deleteDraftIfUnchanged(current, key, body))
      const hasReviewAnchor =
        item.source.type === 'pr' &&
        Boolean(comment.path) &&
        typeof comment.line === 'number' &&
        typeof comment.id === 'number'
      // Without a review anchor the reply posts as an issue comment that mentions the author.
      const postedBody = hasReviewAnchor ? body : `@${commentAuthor(comment)} ${body}`
      try {
        const { comment: reply } = await sendGitHubCommentReply({
          client,
          repoId: item.source.repoId,
          number: item.source.number,
          prRepo: requireGitHubTaskTarget(item.source).repository,
          isPullRequest: item.source.type === 'pr',
          issueType: item.source.type,
          comment,
          body
        })
        clearDraft()
        if (!isCurrent()) {
          refreshIfReopened(send)
          return
        }
        setDetailPayload((current) =>
          current?.provider === 'github' && current.targetKey === githubTaskKey(item.source)
            ? { ...current, comments: [...current.comments, reply] }
            : current
        )
      } catch (err) {
        if (isCommentSendUnconfirmed(err)) {
          holdUnconfirmedCommentSend(send, slot, postedBody, clearDraft)
        } else if (!isCurrent()) {
          noteCommentNotSent(send, slot)
        }
        if (!isCurrent()) {
          return
        }
        triggerError()
        setError(
          err instanceof Error
            ? err.message
            : translate('tasks.itemActions.replyFailed', 'Failed to reply')
        )
      } finally {
        finish()
      }
    },
    [claimPublication, client, itemReplyDrafts, tryBeginMutation]
  )

  const mergeHostedReview = useCallback(
    async (
      item: Extract<TaskItem, { provider: 'github' }> | Extract<TaskItem, { provider: 'gitlab' }>,
      method: HostedReviewMergeMethod
    ): Promise<void> => {
      if (!client) {
        return
      }
      if (item.provider === 'github' && item.source.type !== 'pr') {
        return
      }
      if (item.provider === 'gitlab' && item.source.type !== 'mr') {
        return
      }
      if (item.provider === 'github' && isGitHubPrMergeBlocked(item)) {
        setError(
          translate(
            'tasks.itemActions.githubMergeConflicts',
            'GitHub reports merge conflicts. Open in GitHub to continue.'
          )
        )
        return
      }
      const finish = tryBeginMutation()
      if (!finish) {
        return
      }
      const refreshList = captureTaskListRefresh()
      setError('')
      const isCurrent = claimPublication(item)
      try {
        const merged =
          item.provider === 'github'
            ? githubPullRequestMerge.interpret(
                await githubPullRequestMerge.request(
                  client,
                  {
                    repo: `id:${item.source.repoId}`,
                    prNumber: item.source.number,
                    prRepo: requireGitHubTaskTarget(item.source).repository,
                    method,
                    expectedHeadSha:
                      (detailPayload?.provider === 'github' &&
                      detailPayload.targetKey === githubTaskKey(item.source)
                        ? detailPayload.headSha
                        : undefined) ?? item.source.headSha
                  },
                  { timeoutMs: 60_000 }
                )
              )
            : gitlabMergeRequestMerge.interpret(
                await gitlabMergeRequestMerge.request(
                  client,
                  {
                    repo: `id:${item.source.repoId}`,
                    iid: item.source.number,
                    method,
                    projectRef: item.source.projectRef
                  },
                  { timeoutMs: 60_000 }
                )
              )
        if (merged.ok === false) {
          throw new Error(
            merged.error ?? translate('tasks.itemActions.mergeFailed', 'Failed to merge')
          )
        }
        triggerSuccess()
        // A merge queue keeps it open until its turn.
        const queued =
          item.provider === 'github' &&
          (item.source.mergeQueueRequired === true ||
            ('queued' in merged && merged.queued === true))
        refreshList(queued ? undefined : item, item.provider, item)
        if (!isCurrent()) {
          return
        }
        setActionItem(null)
      } catch (err) {
        if (!isCurrent()) {
          return
        }
        triggerError()
        setError(
          err instanceof Error
            ? err.message
            : translate('tasks.itemActions.mergeFailed', 'Failed to merge')
        )
      } finally {
        finish()
      }
    },
    [claimPublication, client, captureTaskListRefresh, detailPayload, tryBeginMutation]
  )

  const setLinearStatus = useCallback(
    async (
      item: Extract<TaskItem, { provider: 'linear' }>,
      state: LinearState,
      options: { closeDetail?: boolean } = {}
    ): Promise<void> => {
      if (!client || !taskUiReady) {
        return
      }
      const finish = tryBeginMutation()
      if (!finish) {
        return
      }
      const refreshList = captureTaskListRefresh()
      setError('')
      try {
        const reply = await linearIssueUpdate.request(client, {
          id: item.source.id,
          workspaceId: item.source.workspaceId,
          updates: { stateId: state.id }
        })
        linearIssueUpdate.interpret(reply)
        const nextState = {
          name: state.name,
          type: state.type,
          color: state.color ?? item.source.state.color
        }
        setItems((current) =>
          current.map((entry) =>
            entry.provider === 'linear' && entry.source.id === item.source.id
              ? createLinearTask({ ...entry.source, state: nextState })
              : entry
          )
        )
        setActionItem((current) => {
          if (!current || current.provider !== 'linear' || current.source.id !== item.source.id) {
            return current
          }
          if (options.closeDetail !== false) {
            return null
          }
          const updated = createLinearTask({
            ...current.source,
            state: nextState
          })
          return updated.provider === 'linear' ? updated : current
        })
        refreshList(undefined, 'linear')
      } catch (err) {
        triggerError()
        setError(
          err instanceof Error
            ? err.message
            : translate(
                'tasks.itemActions.updateLinearIssueFailed',
                'Failed to update Linear issue'
              )
        )
      } finally {
        finish()
      }
    },
    [client, captureTaskListRefresh, tryBeginMutation, taskUiReady]
  )
  return {
    ...model,
    replySendNotice: commentSendNotice,
    replyToGitHubComment,
    mergeHostedReview,
    setLinearStatus
  }
}

export type GithubReplyMergeActionsModel = GithubCheckFileActionsModel &
  ReturnType<typeof useMobileTasksGithubReplyMergeActions>
