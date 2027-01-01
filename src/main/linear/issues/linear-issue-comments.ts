import { taskProviderFailure } from '../../../shared/work-items/task-provider-failure'
import { runLinearMutation } from '../requests/linear-mutation'
import type { LinearComment } from '../../../shared/linear/issue-types'
import { acquire, release } from '../requests/linear-request-concurrency'
import { clearToken } from '../accounts/linear-token-store'
import { getClients, getPublicFileUrlClient, isAuthError } from '../accounts/linear-account-client'
import {
  ISSUE_COMMENTS_QUERY,
  type LinearIssueCommentsResponse,
  type LinearRawVariables
} from './linear-issue-query-documents'
import {
  LinearWriteFailure,
  confirmCreatedLinearWrite,
  confirmPresentLinearWrite,
  readAttachmentWriteRecord,
  readCommentWriteRecord,
  requireLinearWriteEntry,
  runLinearWrite,
  type LinearAttachmentWriteRecord,
  type LinearCommentWriteRecord
} from './linear-issue-write-support'

export async function addIssueComment(
  issueId: string,
  body: string,
  workspaceId?: string | null,
  options?: { id?: string; parentId?: string | null }
): Promise<
  | { ok: true; id: string; url?: string | null; parentId?: string | null }
  | { ok: false; error: string }
> {
  return runLinearMutation(workspaceId, async (entry) => {
    const result = await entry.client.createComment({
      ...(options?.id ? { id: options.id } : {}),
      issueId,
      body,
      ...(options?.parentId ? { parentId: options.parentId } : {})
    })
    if (!result.success) {
      return taskProviderFailure('linear.commentFailed', 'Failed to create comment')
    }
    const comment = await result.comment
    return {
      ok: true,
      id: comment?.id ?? '',
      url: comment?.url ?? null,
      parentId: options?.parentId ?? null
    }
  })
}

export async function addIssueCommentForAgent(
  issueId: string,
  body: string,
  workspaceId: string,
  options: { id: string; parentId?: string | null; signal?: AbortSignal; beforeInvoke?: () => void }
): Promise<LinearCommentWriteRecord> {
  const entry = await requireLinearWriteEntry(workspaceId)

  return runLinearWrite(
    entry,
    options.signal,
    async (client) => {
      const result = await client.createComment({
        id: options.id,
        issueId,
        body,
        ...(options.parentId ? { parentId: options.parentId } : {})
      })
      if (!result.success) {
        throw new LinearWriteFailure('failed', 'Failed to create comment')
      }
      options.signal?.throwIfAborted()
      return confirmCreatedLinearWrite(
        'Comment was created but could not be retrieved',
        async () => result.comment,
        (id) => readCommentWriteRecord(client, id, options.signal)
      )
    },
    options.beforeInvoke
  )
}

export async function updateIssueCommentForAgent(
  commentId: string,
  body: string,
  workspaceId: string,
  options: { signal?: AbortSignal; beforeInvoke?: () => void } = {}
): Promise<LinearCommentWriteRecord> {
  const entry = await requireLinearWriteEntry(workspaceId)

  return runLinearWrite(
    entry,
    options.signal,
    async (client) => {
      const result = await client.updateComment(commentId, { body })
      if (!result.success) {
        throw new LinearWriteFailure('failed', 'Failed to edit comment')
      }
      return confirmPresentLinearWrite('Comment was edited but could not be retrieved', () =>
        readCommentWriteRecord(client, commentId, options.signal)
      )
    },
    options.beforeInvoke
  )
}

export async function deleteIssueCommentForAgent(
  commentId: string,
  workspaceId: string,
  options: { signal?: AbortSignal; beforeInvoke?: () => void } = {}
): Promise<void> {
  const entry = await requireLinearWriteEntry(workspaceId)

  await runLinearWrite(
    entry,
    options.signal,
    async (client) => {
      const result = await client.deleteComment(commentId)
      if (!result.success) {
        throw new LinearWriteFailure('failed', 'Failed to delete comment')
      }
    },
    options.beforeInvoke
  )
}

export async function createIssueAttachment(
  issueId: string,
  input: { id: string; title: string; url: string },
  workspaceId: string,
  options: { signal?: AbortSignal; beforeInvoke?: () => void } = {}
): Promise<LinearAttachmentWriteRecord> {
  const entry = await requireLinearWriteEntry(workspaceId)

  return runLinearWrite(
    entry,
    options.signal,
    async (client) => {
      const result = await client.createAttachment({
        id: input.id,
        issueId,
        title: input.title,
        url: input.url
      })
      if (!result.success) {
        throw new LinearWriteFailure('failed', 'Failed to create attachment')
      }
      options.signal?.throwIfAborted()
      return confirmCreatedLinearWrite(
        'Attachment was created but could not be retrieved',
        async () => result.attachment,
        (id) => readAttachmentWriteRecord(client, id, options.signal)
      )
    },
    options.beforeInvoke
  )
}

export async function getIssueComments(
  issueId: string,
  workspaceId?: string | null
): Promise<LinearComment[]> {
  const entry = (await getClients(workspaceId))[0]
  if (!entry) {
    return []
  }

  await acquire()
  try {
    const result = await getPublicFileUrlClient(entry).client.rawRequest<
      LinearIssueCommentsResponse,
      LinearRawVariables
    >(ISSUE_COMMENTS_QUERY, { id: issueId })
    const nodes = result.data?.issue?.comments?.nodes ?? []
    const comments = nodes.map((node) => ({
      id: node.id,
      body: node.body ?? '',
      createdAt: node.createdAt ?? '',
      user: node.user
        ? {
            displayName: node.user.displayName ?? '',
            avatarUrl: node.user.avatarUrl ?? undefined
          }
        : undefined
    }))
    // Why: Linear sends newest first; oldest-first matches linear.app and where new comments land.
    return comments.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  } catch (error) {
    if (isAuthError(error)) {
      await clearToken(entry.workspace.id)
      throw error
    }
    console.warn('[linear] getIssueComments failed:', error)
    return []
  } finally {
    release()
  }
}
