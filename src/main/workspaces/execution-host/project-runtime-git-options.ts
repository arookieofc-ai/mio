import type { Repo } from '../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import {
  resolveLocalProjectRuntimeForRepo,
  type ProjectRuntimeResolutionStore
} from './local-project-runtime-resolution'
import type {
  ProjectExecutionRuntimeResolution,
  ResolvedProjectExecutionRuntime
} from '../../../shared/execution-host/project-execution-runtime'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import { wslHostsOptedIn } from '../../wsl/host-lifecycle/wsl-host-gate'
import { wslBridgeOffline } from '../../wsl/host-lifecycle/wsl-bridge-offline-policy'

export type LocalProjectGitExecOptions = {
  cwd: string
  wslDistro?: string
}

export type LocalProjectWorktreeGitOptions = {
  wslDistro?: string
}

export type LocalProjectGhExecOptions = LocalProjectWorktreeGitOptions & {
  ghAccount?: Repo['ghAccount']
}

export function getLocalProjectGitExecOptions(
  store: ProjectRuntimeResolutionStore,
  repo: Repo
): LocalProjectGitExecOptions {
  // Keep Git aligned with agent/terminal runtimes; repair states must not silently select host Git.
  return getLocalProjectGitExecOptionsForRuntime(
    repo,
    resolveLocalProjectRuntimeForRepo(store, repo)
  )
}

function getLocalProjectGitExecOptionsForRuntime(
  repo: Repo,
  projectRuntime: ProjectExecutionRuntimeResolution | undefined
): LocalProjectGitExecOptions {
  const runtime = getResolvedProjectRuntime(projectRuntime)
  if (!runtime) {
    return { cwd: repo.path }
  }
  if (runtime.kind === 'wsl' && runtime.git !== 'windows-host') {
    return { cwd: repo.path, wslDistro: runtime.distro }
  }
  return { cwd: repo.path }
}

function getResolvedProjectRuntime(
  projectRuntime: ProjectExecutionRuntimeResolution | undefined
): ResolvedProjectExecutionRuntime | undefined {
  if (!projectRuntime) {
    return undefined
  }
  if (projectRuntime.status === 'repair-required') {
    throw new Error(
      `Project runtime requires repair before git execution: ${projectRuntime.repair.reason}`
    )
  }
  return projectRuntime.runtime
}

/** The agent runtime can be WSL even when Mio's Git stays on the Windows host. */
export function getLocalProjectRuntimeWslDistroForRuntime(
  projectRuntime: ProjectExecutionRuntimeResolution | undefined
): string | undefined {
  const runtime = getResolvedProjectRuntime(projectRuntime)
  return runtime?.kind === 'wsl' ? runtime.distro : undefined
}

export function getLocalProjectWorktreeGitOptions(
  store: ProjectRuntimeResolutionStore,
  repo: Repo
): LocalProjectWorktreeGitOptions {
  const { wslDistro } = getLocalProjectGitExecOptions(store, repo)
  return wslDistro ? { wslDistro } : {}
}

/** Include the repo’s gh account binding; worktree Git options alone use the ambient login. */
export function getLocalProjectGhExecOptions(
  store: ProjectRuntimeResolutionStore,
  repo: Repo
): LocalProjectGhExecOptions {
  return {
    ...getLocalProjectWorktreeGitOptions(store, repo),
    ...(repo.ghAccount ? { ghAccount: repo.ghAccount } : {})
  }
}

/** Speculative prefetch falls back to host Git for unresolved runtimes instead of raising a repair error. */
export function getWorktreeCreatePrefetchGitOptions(
  store: ProjectRuntimeResolutionStore,
  repo: Repo
): LocalProjectWorktreeGitOptions {
  if (isFolderRepo(repo)) {
    return {}
  }
  const projectRuntime = resolveLocalProjectRuntimeForRepo(store, repo)
  if (!projectRuntime || projectRuntime.status !== 'resolved') {
    return {}
  }
  return getLocalProjectWorktreeGitOptionsForRuntime(repo, projectRuntime)
}

/** Base-ref and remote-identity reads follow the runtime only once the user opted in to WSL hosts. */
export function getProjectRuntimeReadGitOptions(
  store: ProjectRuntimeResolutionStore,
  repo: Repo
): LocalProjectWorktreeGitOptions {
  return wslHostsOptedIn(store.getSettings?.())
    ? getWorktreeCreatePrefetchGitOptions(store, repo)
    : {}
}

export function getLocalProjectWorktreeGitOptionsForRuntime(
  repo: Repo,
  projectRuntime: ProjectExecutionRuntimeResolution | undefined
): LocalProjectWorktreeGitOptions {
  // Reuse batch-resolved runtimes to avoid rescanning projects per repo during polls.
  const { wslDistro } = getLocalProjectGitExecOptionsForRuntime(repo, projectRuntime)
  return wslDistro ? { wslDistro } : {}
}

/** Unresolved runtimes retain Windows-side worktree placement instead of blocking creation. */
export function getWorktreeMirrorDistro(
  store: ProjectRuntimeResolutionStore,
  repo: Repo
): string | undefined {
  return getWorktreeMirrorDistroForRuntime(resolveLocalProjectRuntimeForRepo(store, repo))
}

/**
 * Where a new worktree goes. While the bridge is offline a local project's folder inside a distro
 * is offline the moment it is saved, so new ones use the Windows workspace folder. Existing
 * mirrored worktrees keep their roots: authorization and identity still read the mirror distro.
 */
export function getWorktreeCreationMirrorDistro(
  store: ProjectRuntimeResolutionStore,
  repo: Repo
): string | undefined {
  const distro = getWorktreeMirrorDistro(store, repo)
  return distro && wslBridgeOffline() && getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
    ? undefined
    : distro
}

export function getWorktreeMirrorDistroForRuntime(
  projectRuntime: ProjectExecutionRuntimeResolution | undefined
): string | undefined {
  if (!projectRuntime || projectRuntime.status !== 'resolved') {
    return undefined
  }
  // Windows Git can't use a worktree WSL Git would create inside the distro.
  return projectRuntime.runtime.kind === 'wsl' && projectRuntime.runtime.git !== 'windows-host'
    ? projectRuntime.runtime.distro
    : undefined
}
