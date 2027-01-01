import { runPullRequestUpdate } from './run-pr-update'
import { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'
import type { LocalGitExecOptions } from '../../repositories/github-repository-identity'
import type { GitHubRepositoryIdentity as GitHubApiRepository } from '../../../../shared/github/repositories/repository-identity'
import { codeHostFailure } from '../../../../shared/source-control/code-host-failure-copy'

type ReviewerUpdate = (
  repoPath: string,
  prNumber: number,
  reviewers: string[],
  connectionId?: string | null,
  prRepo?: GitHubApiRepository | null,
  localGitOptions?: LocalGitExecOptions
) => Promise<{ ok: true } | { ok: false; error: string }>

function reviewerUpdateArgs(
  repository: GitHubApiRepository,
  prNumber: number,
  logins: string[],
  operation: 'add' | 'remove'
): string[] {
  if (logins.every((login) => /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(login))) {
    return [
      'api',
      '-X',
      operation === 'add' ? 'POST' : 'DELETE',
      `repos/${repository.owner}/${repository.repo}/pulls/${prNumber}/requested_reviewers`,
      ...logins.flatMap((login) => ['--raw-field', `reviewers[]=${login}`])
    ]
  }
  return [
    'pr',
    'edit',
    String(prNumber),
    operation === 'add' ? '--add-reviewer' : '--remove-reviewer',
    logins.join(','),
    '--repo',
    `${repository.owner}/${repository.repo}`
  ]
}

async function updatePRReviewers(
  operation: 'add' | 'remove',
  ...args: Parameters<ReviewerUpdate>
): ReturnType<ReviewerUpdate> {
  const [repoPath, prNumber, reviewers, connectionId, prRepo, localGitOptions = {}] = args
  const logins = reviewers.map((reviewer) => reviewer.trim()).filter(Boolean)
  if (logins.length === 0) {
    return codeHostFailure('github.reviewerRequired')
  }
  return runPullRequestUpdate(
    repoPath,
    prRepo,
    connectionId,
    localGitOptions,
    (ownerRepo, ghOptions) => {
      const args = reviewerUpdateArgs(ownerRepo, prNumber, logins, operation)
      return ghExecFileAsync(args, {
        ...ghOptions,
        env: { ...process.env, GH_PROMPT_DISABLED: '1' }
      })
    },
    (message) => ({ ok: false, error: message })
  )
}

export const requestPRReviewers: ReviewerUpdate = (...args) => updatePRReviewers('add', ...args)

export const removePRReviewers: ReviewerUpdate = (...args) => updatePRReviewers('remove', ...args)
