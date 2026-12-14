import { randomUUID } from 'node:crypto'
import { refuseWslHostWindowsDrivePath } from '../terminal/launch/wsl-host-windows-drive-guard'
import { DEFAULT_REPO_BADGE_COLOR } from '../../../shared/repository/appearance/repo-badge-color'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { Repo } from '../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { readGitCommandFailureStderr } from '../../../shared/git/commands/git-command-failure-text'
import { getGitCloneFailureMessage } from '../../../shared/git/remotes/git-clone-failure-message'
import type {
  CloneTargetArgs,
  CloneTargetCheck
} from '../../../shared/git/clone/clone-target-check'
import { invalidateAuthorizedRootsCache } from '../../ipc/worktrees/removal/registered-worktree-roots-cache'
import { getRepoName } from '../../git/repositories/repository-name'
import { prepareLocalWorktreeRootForRepo } from '../../workspaces/creation/worktree-root-preparation'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { runtimeRepoIsRegistrationCandidate } from '../workspaces/catalog/runtime-worktree-selection'
import { findExtraFolderWorkspaceIds } from '../../workspaces/catalog/folder-workspace-meta-presence'

type RuntimeRepositoryCloneDependencies = {
  getStore: () => RuntimeStore | null
  invalidateResolvedWorktrees: () => void
  invalidateWorktreeScan: (repoId: string) => void
  notifyReposChanged: () => void
}

// Git runs here; an SSH row with the same path refers to another machine.
function findRegistrationCandidateAt(
  store: RuntimeStore,
  pathKeys: string[],
  getClonePathComparisonKey: (repoPath: string) => string,
  executionHostId?: ExecutionHostId | null
): Repo | undefined {
  return store
    .getRepos()
    .find(
      (repo) =>
        pathKeys.includes(getClonePathComparisonKey(repo.path)) &&
        runtimeRepoIsRegistrationCandidate(repo, executionHostId)
    )
}

export class RuntimeRepositoryCloneController {
  constructor(private readonly deps: RuntimeRepositoryCloneDependencies) {}

  async checkTarget(
    args: CloneTargetArgs,
    executionHostId?: ExecutionHostId | null
  ): Promise<CloneTargetCheck> {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    const [{ checkCloneTarget }, { getClonePathComparisonKey }] = await Promise.all([
      import('../../git/repositories/cloning/clone-target-check'),
      import('../../git/repositories/cloning/repo-clone-path')
    ])
    return checkCloneTarget(
      { ...args, url: args.url.trim(), destination: args.destination.trim() },
      (pathKeys) =>
        findRegistrationCandidateAt(store, pathKeys, getClonePathComparisonKey, executionHostId),
      LOCAL_EXECUTION_HOST_ID
    )
  }

  async clone(
    url: string,
    destination: string,
    executionHostId?: ExecutionHostId | null,
    folderName?: string
  ): Promise<Repo> {
    if (!this.deps.getStore()) {
      throw new Error('runtime_unavailable')
    }
    const trimmedUrl = url.trim()
    const trimmedDestination = destination.trim()
    if (!trimmedDestination) {
      throw new Error('Clone destination is required')
    }
    const [{ deriveValidatedClonePath }, { runWithResolvedClonePathLock }] = await Promise.all([
      import('../../git/repositories/cloning/repo-clone-path'),
      import('../../git/repositories/cloning/clone-path-lock')
    ])
    const clonePath = deriveValidatedClonePath({
      url: trimmedUrl,
      destination: trimmedDestination,
      folderName
    })
    await refuseWslHostWindowsDrivePath(trimmedDestination)
    return runWithResolvedClonePathLock(
      clonePath,
      async ({ resolvedDestination, resolvedClonePath }) => {
        if (resolvedDestination !== trimmedDestination) {
          await refuseWslHostWindowsDrivePath(resolvedDestination)
        }
        return this.cloneAfterPathLock(
          trimmedUrl,
          resolvedDestination,
          resolvedClonePath,
          clonePath,
          executionHostId
        )
      }
    )
  }

  private async cloneAfterPathLock(
    trimmedUrl: string,
    trimmedDestination: string,
    clonePath: string,
    typedClonePath: string,
    executionHostId?: ExecutionHostId | null
  ): Promise<Repo> {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    const [
      { ensureCloneDestination, getClonePathComparisonKey, getSavedProjectPathKeys },
      {
        claimStagedCloneTarget,
        cleanupFailedCloneTarget,
        cloneTargetExists,
        publishOrPreserveStagedCloneTarget
      },
      { reuseSavedCloneTarget },
      { gitExecFileAsync },
      { promptGuardGitEnv },
      { resolveClonedFolderConversion },
      { inspectGitRepoForRegistrationAsync },
      { detectRepoLocalMetadata }
    ] = await Promise.all([
      import('../../git/repositories/cloning/repo-clone-path'),
      import('../../git/repositories/cloning/staged-clone-target'),
      import('../../git/repositories/cloning/saved-clone-target'),
      import('../../git/command-runner/git-exec-file'),
      import('../../git/command-runner/git-environment/git-process-env'),
      import('../../workspaces/catalog/folder-repo-git-conversion'),
      import('../../git/repositories/discovery/repo-detection'),
      import('../../repository-icons/repo-icon-autodetect')
    ])
    let savedPathKeys = await getSavedProjectPathKeys(typedClonePath)
    const findSaved = (): Repo | undefined =>
      findRegistrationCandidateAt(store, savedPathKeys, getClonePathComparisonKey, executionHostId)
    const reused = await reuseSavedCloneTarget(findSaved, trimmedUrl, LOCAL_EXECUTION_HOST_ID)
    if (reused) {
      return reused
    }

    await ensureCloneDestination(trimmedDestination)
    const targetExists = await cloneTargetExists(clonePath)
    const staged = targetExists ? null : await claimStagedCloneTarget(trimmedDestination)
    // When a folder already exists the clone targets it directly but must never delete foreign content.
    const gitTargetPath = staged ? staged.stagingPath : clonePath
    const claimedTarget = staged
      ? staged.claimedTarget
      : { canCleanup: false, ownedDirectoryIdentity: null }
    const treeTermination: { promise: Promise<void> | null; settled: boolean } = {
      promise: null,
      settled: false
    }
    try {
      await gitExecFileAsync(['clone', '--progress', '--', trimmedUrl, gitTargetPath], {
        cwd: trimmedDestination,
        // Host Git on purpose: the clone makes a new repo no project owns, even inside one.
        hostGit: true,
        admissionTier: 'interactive',
        env: promptGuardGitEnv(),
        allowTruncatedOutput: true,
        maxBuffer: 64 * 1024,
        terminationBarrier: 'wait-for-posix-group',
        observeTreeTermination: (verified) => {
          treeTermination.promise = verified
          treeTermination.settled = false
          void verified.then(() => {
            if (treeTermination.promise === verified) {
              treeTermination.settled = true
            }
          })
        }
      })
    } catch (error) {
      // Cleanup is ownership-verified: only the staging folder this clone created is removed.
      await cleanupFailedCloneTarget({
        gitTargetPath,
        claimedTarget,
        treeTermination
      })
      const stderr =
        readGitCommandFailureStderr(error) ??
        (error instanceof Error ? error.message : String(error))
      throw new Error(`Clone failed: ${getGitCloneFailureMessage(stderr, { clonePath })}`)
    }
    if (staged) {
      // Rename into the real path only after Git completed; foreign folders are never overwritten.
      await publishOrPreserveStagedCloneTarget(staged, clonePath)
    }

    savedPathKeys = await getSavedProjectPathKeys(typedClonePath)
    const existing = findSaved()
    if (existing) {
      const conversion = await resolveClonedFolderConversion(store, existing)
      const current = findSaved()
      if (
        current &&
        conversion &&
        findExtraFolderWorkspaceIds(current, store.getAllWorktreeMeta()).length === 0 &&
        current.path === existing.path &&
        isFolderRepo(current) &&
        runtimeRepoIsRegistrationCandidate(current, executionHostId)
      ) {
        const updated = store.updateRepo(current, { kind: 'git', ...conversion })
        if (updated) {
          await prepareLocalWorktreeRootForRepo(store, updated)
          invalidateAuthorizedRootsCache()
          this.invalidate(updated.id)
          return updated
        }
      }
      // Recloning replaced the project root; invalidate cached worktree/authorized-root answers from before it returned.
      if (current) {
        await prepareLocalWorktreeRootForRepo(store, current)
        invalidateAuthorizedRootsCache()
        this.invalidate(current.id)
        return current
      }
    }
    // cloneRepo validated and cloned locally; runtime row stamps do not change where files live.
    // Register Git's checkout path so the clone stays its own selected checkout.
    const repoPath = (await inspectGitRepoForRegistrationAsync(clonePath)).rootPath
    const detected = await detectRepoLocalMetadata({
      repoPath,
      kind: 'git',
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
    const repo: Repo = {
      id: randomUUID(),
      path: repoPath,
      displayName: getRepoName(typedClonePath),
      badgeColor: DEFAULT_REPO_BADGE_COLOR,
      ...(executionHostId != null ? { executionHostId } : {}),
      ...detected,
      addedAt: Date.now(),
      kind: 'git',
      externalWorktreeVisibilityLegacy: false
    }
    store.addRepo(repo)
    await prepareLocalWorktreeRootForRepo(store, repo)
    invalidateAuthorizedRootsCache()
    this.invalidate(repo.id)
    return store.getRepo(repo.id) ?? repo
  }

  private invalidate(repoId: string): void {
    this.deps.invalidateResolvedWorktrees()
    this.deps.invalidateWorktreeScan(repoId)
    this.deps.notifyReposChanged()
  }
}
