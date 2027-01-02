import type { Repo } from '../../../../shared/repository/repo-types'
import type { LocalProjectGhExecOptions } from '../../../workspaces/execution-host/project-runtime-git-options'

export type LocalGitArgs = [] | [LocalProjectGhExecOptions]

export type RuntimeGitHubCommandDeps<Selector = string> = {
  resolveRepo: (selector: Selector) => Promise<Repo>
  getLocalGitArgs: (repo: Repo) => LocalGitArgs
}
