import type { GitHubRepositoryIdentity } from '../../../../shared/github/repositories/repository-identity'
import {
  classifiedFailure,
  codeHostFailure,
  type CodeHostFailure
} from '../../../../shared/source-control/code-host-failure-copy'
import type { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'
import { classifyPullRequestUpdateError } from '../../api/gh-error-classification'
import { acquire, release } from '../../execution/github-operation-slots'
import { invalidateReviewLookupsAfterPRMutation } from '../../pull-requests/refresh/pr-mutation-review-invalidation'
import {
  resolveGitHubRepoExecution,
  type GitHubRepoExecOptions
} from '../../repositories/github-api-repository'
import type { LocalGitExecOptions } from '../../repositories/github-repository-identity'

export async function runPullRequestUpdate(
  repoPath: string,
  prRepo: GitHubRepositoryIdentity | null | undefined,
  connectionId: string | null | undefined,
  localGitOptions: LocalGitExecOptions,
  write: (
    repository: GitHubRepositoryIdentity,
    options: GitHubRepoExecOptions
  ) => ReturnType<typeof ghExecFileAsync>,
  failure: (message: string) => CodeHostFailure = (message) =>
    classifiedFailure(classifyPullRequestUpdateError(message))
): Promise<{ ok: true } | CodeHostFailure> {
  const { ownerRepo, ghOptions } = await resolveGitHubRepoExecution(
    repoPath,
    prRepo,
    connectionId,
    localGitOptions
  )
  if (!ownerRepo) {
    return codeHostFailure('github.repoUnresolved')
  }
  await acquire()
  try {
    await write(ownerRepo, ghOptions)
    return { ok: true }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unknown error'
    return failure(message)
  } finally {
    invalidateReviewLookupsAfterPRMutation(repoPath, connectionId)
    release()
  }
}
