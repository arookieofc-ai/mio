import { runPullRequestUpdate } from './run-pr-update'
import { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'
import type { LocalGitExecOptions } from '../../repositories/github-repository-identity'
import type { GitHubRepositoryIdentity as GitHubApiRepository } from '../../../../shared/github/repositories/repository-identity'

function readyStateUpdate(ready: boolean) {
  return (
    repoPath: string,
    prNumber: number,
    connectionId?: string | null,
    prRepo?: GitHubApiRepository | null,
    localGitOptions: LocalGitExecOptions = {}
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    return runPullRequestUpdate(
      repoPath,
      prRepo,
      connectionId,
      localGitOptions,
      (ownerRepo, ghOptions) =>
        ghExecFileAsync(
          [
            'pr',
            'ready',
            String(prNumber),
            '--repo',
            `${ownerRepo.owner}/${ownerRepo.repo}`,
            ...(ready ? [] : ['--undo'])
          ],
          ghOptions
        )
    )
  }
}

export const markPRReadyForReview = readyStateUpdate(true)

// `gh pr ready --undo` turns an open pull request back into a draft.
export const markPRDraft = readyStateUpdate(false)
