import type { GitHubRepositoryIdentity } from '../../../../src/shared/github/repositories/repository-identity'
import { translate } from '../../i18n/mobile-i18n'
import { triggerError } from '../../platform/haptics/haptics'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type {
  DetailComment,
  GitHubAssignableUser,
  GitHubDetailFile
} from '../mobile-tasks-provider-detail-types'
import type { GitHubProjectRow } from '../mobile-tasks-view-state-types'
import { commentAuthor } from './mobile-tasks-item-comments'
import {
  githubIssueCommentWrite,
  githubReviewCommentReplyWrite
} from './mobile-task-item-comment-operations'

export const taskErrorMessage = (err: unknown, fallback: () => string): string =>
  err instanceof Error ? err.message : fallback()

export function mergeGitHubReviewRequests(
  existing: readonly GitHubAssignableUser[],
  addedLogins: readonly string[]
): GitHubAssignableUser[] {
  const byLogin = new Map<string, GitHubAssignableUser>()
  for (const reviewer of existing) {
    const login = reviewer.login.trim()
    if (login) {
      byLogin.set(login.toLowerCase(), reviewer)
    }
  }
  for (const login of addedLogins) {
    const normalized = login.trim().replace(/^@/, '')
    if (normalized && !byLogin.has(normalized.toLowerCase())) {
      byLogin.set(normalized.toLowerCase(), { login: normalized, name: null, avatarUrl: null })
    }
  }
  return Array.from(byLogin.values())
}

export function withGitHubFileViewedState(
  files: readonly GitHubDetailFile[],
  path: string,
  viewed: boolean
): GitHubDetailFile[] {
  return files.map((candidate) =>
    candidate.path === path
      ? { ...candidate, viewerViewedState: viewed ? 'VIEWED' : 'UNVIEWED' }
      : candidate
  )
}

export function withGitHubThreadResolved(
  comments: readonly DetailComment[],
  threadId: string,
  isResolved: boolean
): DetailComment[] {
  return comments.map((candidate) =>
    candidate.threadId === threadId ? { ...candidate, isResolved } : candidate
  )
}

export async function sendGitHubCommentReply(args: {
  client: RpcClient
  repoId: string
  number: number
  prRepo: GitHubRepositoryIdentity | null | undefined
  isPullRequest: boolean
  issueType: 'issue' | 'pr'
  comment: DetailComment
  body: string
}): Promise<{ comment: DetailComment; postedBody: string }> {
  const { client, repoId, number, prRepo, isPullRequest, issueType, comment, body } = args
  const reviewAnchor =
    isPullRequest &&
    comment.path &&
    typeof comment.line === 'number' &&
    typeof comment.id === 'number'
      ? { path: comment.path, line: comment.line, commentId: comment.id }
      : null
  // Without a review anchor the reply posts as an issue comment that mentions the author.
  const postedBody = reviewAnchor ? body : `@${commentAuthor(comment)} ${body}`
  const written = reviewAnchor
    ? githubReviewCommentReplyWrite.interpret(
        await githubReviewCommentReplyWrite.request(
          client,
          {
            repo: `id:${repoId}`,
            prNumber: number,
            prRepo,
            commentId: reviewAnchor.commentId,
            body,
            threadId: comment.threadId,
            path: reviewAnchor.path,
            line: reviewAnchor.line
          },
          { timeoutMs: 30_000 }
        )
      )
    : githubIssueCommentWrite.interpret(
        await githubIssueCommentWrite.request(
          client,
          {
            repo: `id:${repoId}`,
            number,
            prRepo,
            body: postedBody,
            type: issueType
          },
          { timeoutMs: 30_000 }
        )
      )
  if (written.ok === false) {
    throw new Error(written.error ?? translate('tasks.itemActions.replyFailed', 'Failed to reply'))
  }
  return {
    postedBody,
    comment: written.comment ?? {
      id: `local-${Date.now()}`,
      body,
      createdAt: new Date().toISOString(),
      author: 'You',
      path: comment.path,
      line: comment.line,
      threadId: comment.threadId
    }
  }
}

export type ProjectBoardMutationHost = {
  setProjectMutating: (next: boolean) => void
  setProjectRowDetailError: (message: string) => void
  reportProjectRowError: (row: GitHubProjectRow, message: string) => void
}

export async function runProjectBoardMutation(
  host: ProjectBoardMutationHost,
  row: GitHubProjectRow,
  fallbackError: () => string,
  work: () => Promise<void>,
  options?: { clearError?: boolean; hapticOnError?: boolean }
): Promise<void> {
  host.setProjectMutating(true)
  if (options?.clearError !== false) {
    host.setProjectRowDetailError('')
  }
  try {
    await work()
  } catch (err) {
    if (options?.hapticOnError !== false) {
      triggerError()
    }
    host.reportProjectRowError(row, taskErrorMessage(err, fallbackError))
  } finally {
    host.setProjectMutating(false)
  }
}
