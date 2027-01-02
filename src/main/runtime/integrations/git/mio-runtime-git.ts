import { lazyCommandSurface } from '../../construction/lazy-command'
import type { RuntimeGitCommandHost } from './runtime-git-command-target'

export function createRuntimeGitCommands(host: RuntimeGitCommandHost) {
  return {
    ...lazyCommandSurface(
      () =>
        import('./runtime-git-status-commands').then(
          ({ RuntimeGitStatusCommands: Ctor }) => new Ctor(host)
        ),
      [
        'getRuntimeGitStatus',
        'getRuntimeGitSubmoduleStatus',
        'checkRuntimeGitIgnoredPaths',
        'getRuntimeGitRefs',
        'getRuntimeGitHistory',
        'getRuntimeGitConflictOperation',
        'getRuntimeGitMutationInFlight',
        'readRuntimeWorktreeAtRiskLocalFiles',
        'switchRuntimeGitBranch',
        'checkoutRuntimeGitBranch',
        'listRuntimeGitLocalBranches'
      ]
    ),
    ...lazyCommandSurface(
      () =>
        import('./runtime-git-diff-commands').then(
          ({ RuntimeGitDiffCommands: Ctor }) => new Ctor(host)
        ),
      [
        'getRuntimeGitDiff',
        'getRuntimeGitBranchCompare',
        'getRuntimeGitCommitCompare',
        'getRuntimeGitBranchDiff',
        'getRuntimeGitCommitDiff',
        'getRuntimeGitRemoteFileUrl',
        'getRuntimeGitRemoteCommitUrl',
        'getRuntimeGitBlame'
      ]
    ),
    ...lazyCommandSurface(
      () =>
        import('./runtime-git-sync-commands').then(
          ({ RuntimeGitSyncCommands: Ctor }) => new Ctor(host)
        ),
      [
        'abortRuntimeGitMerge',
        'abortRuntimeGitRebase',
        'continueRuntimeGitRebase',
        'readRuntimeGitRebaseAutoStash',
        'getRuntimeGitUpstreamStatus',
        'fetchRuntimeGit',
        'syncRuntimeGitForkDefaultBranch',
        'pullRuntimeGit',
        'fastForwardRuntimeGit',
        'rebaseRuntimeGitFromBase',
        'pushRuntimeGit',
        'commitRuntimeGit',
        'createRuntimeGitBranch',
        'cherryPickRuntimeGit',
        'revertRuntimeGit',
        'sequencerAbortRuntimeGit',
        'sequencerContinueRuntimeGit',
        'completeRuntimeGitMerge'
      ]
    ),
    ...lazyCommandSurface(
      () =>
        import('./runtime-git-generation-commands').then(
          ({ RuntimeGitGenerationCommands: Ctor }) => new Ctor(host)
        ),
      [
        'generateRuntimeCommitMessage',
        'cancelRuntimeGenerateCommitMessage',
        'generateRuntimePullRequestFields',
        'cancelRuntimeGeneratePullRequestFields',
        'discoverRuntimeCommitMessageModels'
      ]
    ),
    ...lazyCommandSurface(
      () =>
        import('./runtime-git-staging-commands').then(
          ({ RuntimeGitStagingCommands: Ctor }) => new Ctor(host)
        ),
      [
        'stageRuntimeGitPath',
        'resolveRuntimeGitConflict',
        'unstageRuntimeGitPath',
        'bulkStageRuntimeGitPaths',
        'bulkUnstageRuntimeGitPaths',
        'bulkDiscardRuntimeGitPaths',
        'discardRuntimeGitPath'
      ]
    )
  }
}

export type RuntimeGitCommands = ReturnType<typeof createRuntimeGitCommands>
