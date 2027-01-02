import type { GitPushTarget } from '../../../worktree/types'

export type GitWorktreeArgs = {
  worktreePath: string
  connectionId?: string
}

export type GitRemoteArgs = GitWorktreeArgs & {
  pushTarget?: GitPushTarget
}

export type GitCommitArgs = GitWorktreeArgs & {
  commitId: string
}

export type GitFileArgs = GitWorktreeArgs & {
  filePath: string
}
