import { runPullRequestUpdate } from './run-pr-update'
import type { GitHubPullRequestStateUpdate } from '../../../../shared/work-items/issue-mutation-types'
import { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'
import type { LocalGitExecOptions } from '../../repositories/github-repository-identity'
import type { GitHubRepositoryIdentity as GitHubApiRepository } from '../../../../shared/github/repositories/repository-identity'

export async function updatePRState(
  repoPath: string,
  prNumber: number,
  updates: GitHubPullRequestStateUpdate,
  connectionId?: string | null,
  prRepo?: GitHubApiRepository | null,
  localGitOptions: LocalGitExecOptions = {}
): Promise<{ ok: true } | { ok: false; error: string }> {
  return runPullRequestUpdate(
    repoPath,
    prRepo,
    connectionId,
    localGitOptions,
    (ownerRepo, ghOptions) => {
      const cmd = updates.state === 'closed' ? 'close' : 'reopen'
      // Use GitHub's supported CLI reopen flow; REST state PATCH can reject reopening.
      return ghExecFileAsync(
        ['pr', cmd, String(prNumber), '--repo', `${ownerRepo.owner}/${ownerRepo.repo}`],
        { ...ghOptions }
      )
    }
  )
}
