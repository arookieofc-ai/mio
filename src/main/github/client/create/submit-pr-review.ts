import { runPullRequestUpdate } from '../update/run-pr-update'
import { githubBodyMediaHeaders } from '../../attachments/body-image-urls'
import { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'
import type { LocalGitExecOptions } from '../../repositories/github-repository-identity'
import type { GitHubRepositoryIdentity as GitHubApiRepository } from '../../../../shared/github/repositories/repository-identity'
import type {
  GitHubPRReviewDraftComment,
  GitHubPRReviewEvent
} from '../../../../shared/github/pull-requests/pull-request-types'
import { FullGitObjectId } from '../../../../shared/rpc-contract/source-control/git-core-params'
import { codeHostFailure } from '../../../../shared/source-control/code-host-failure-copy'

function isValidReviewComment(comment: GitHubPRReviewDraftComment): boolean {
  return (
    typeof comment?.path === 'string' &&
    comment.path.trim().length > 0 &&
    !comment.path.includes('\0') &&
    (comment.side === 'LEFT' || comment.side === 'RIGHT') &&
    Number.isSafeInteger(comment.line) &&
    comment.line > 0 &&
    (comment.startLine === undefined ||
      (Number.isSafeInteger(comment.startLine) &&
        comment.startLine > 0 &&
        comment.startLine <= comment.line)) &&
    typeof comment.body === 'string' &&
    comment.body.trim().length > 0
  )
}

export async function submitPRReview(
  repoPath: string,
  prNumber: number,
  event: GitHubPRReviewEvent,
  body: string,
  connectionId?: string | null,
  prRepo?: GitHubApiRepository | null,
  localGitOptions: LocalGitExecOptions = {},
  {
    commitId,
    comments = []
  }: { commitId?: string; comments?: readonly GitHubPRReviewDraftComment[] } = {}
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Array.isArray(comments)) {
    return codeHostFailure('invalidRequest', 'Review comments must be an array.')
  }
  if (
    (commitId !== undefined || comments.length > 0) &&
    !FullGitObjectId.safeParse(commitId).success
  ) {
    return codeHostFailure('invalidRequest', 'A full commit SHA is required for the review.')
  }
  const trimmedBody = body.trim()
  if (comments.length > 0 && event === 'REQUEST_CHANGES' && !trimmedBody) {
    return codeHostFailure('invalidRequest', 'Enter a review summary to request changes.')
  }
  const invalidCommentIndex = comments.findIndex((comment) => !isValidReviewComment(comment))
  if (invalidCommentIndex !== -1) {
    return codeHostFailure(
      'invalidRequest',
      `Review comment ${invalidCommentIndex + 1} needs a valid file path, line range, side, and body.`
    )
  }

  const reviewCommit = commitId?.toLowerCase()
  const inlineReview = comments.length
    ? JSON.stringify({
        event,
        body: trimmedBody,
        commit_id: reviewCommit,
        comments: comments.map(({ path, line, side, startLine, body: commentBody }) => ({
          path,
          line,
          side,
          body: commentBody,
          ...(startLine !== undefined && startLine !== line
            ? { start_line: startLine, start_side: side }
            : {})
        }))
      })
    : undefined

  return runPullRequestUpdate(
    repoPath,
    prRepo,
    connectionId,
    localGitOptions,
    (ownerRepo, ghOptions) => {
      const reviewFields =
        inlineReview === undefined
          ? [
              '--raw-field',
              `event=${event}`,
              ...(trimmedBody ? ['--raw-field', `body=${trimmedBody}`] : []),
              ...(reviewCommit ? ['--raw-field', `commit_id=${reviewCommit}`] : [])
            ]
          : ['--input', '-']
      return ghExecFileAsync(
        [
          'api',
          ...githubBodyMediaHeaders(trimmedBody),
          '-X',
          'POST',
          `repos/${ownerRepo.owner}/${ownerRepo.repo}/pulls/${prNumber}/reviews`,
          ...reviewFields
        ],
        inlineReview === undefined ? ghOptions : { ...ghOptions, stdin: inlineReview }
      )
    }
  )
}
