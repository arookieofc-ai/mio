import type { OnDesktopEvent, OnDesktopSignal } from '../../desktop-contracts'
import type { GroupHookCheckResult } from '../../../project/groups/project-group-hooks'
import type { RepoCreateFailure } from '../../../repository/creation/repo-create-failure-copy'
import type { CloneTargetArgs, CloneTargetCheck } from '../../../git/clone/clone-target-check'
import type { ExecutionHostId } from '../../../execution-host/execution-host'
import type { GhAccountBinding } from '../../../github/accounts/account-binding'
import type {
  NestedRepoScanResult,
  ProjectGroup,
  ProjectGroupUpdate,
  ProjectGroupMutation,
  ProjectGroupImportMode,
  ProjectGroupImportResult
} from '../../../project/groups/project-group-types'
import type {
  Project,
  ProjectHostSetup,
  ProjectHostSetupCreateArgs,
  ProjectHostSetupCreateResult,
  ProjectHostSetupDeleteArgs,
  ProjectHostSetupDeleteResult,
  ProjectHostSetupExistingFolderArgs,
  ProjectHostSetupResult,
  ProjectHostSetupUpdateArgs,
  ProjectHostSetupUpdateResult,
  ProjectUpdateArgs
} from '../../../project/project-types'
import type {
  BaseRefDefaultResult,
  BaseRefSearchResult,
  Repo
} from '../../../repository/repo-types'
import type { WslMovedProject } from '../../../wsl-move/wsl-moved-project'
import type { HostRepoCatalogSnapshot } from '../../../execution-host/host-repo-catalog-snapshot'

type BaseRefSearchArgs = {
  repoId: string
  query: string
  limit?: number
  hostId?: ExecutionHostId
}

export type RepositoryApi = {
  list: () => Promise<Repo[]>
  /** Local projects a WSL host now owns: read-only, listed only for their existing chats. */
  listWslMoved: () => Promise<WslMovedProject[]>
  /** Saved WSL host project lists by environment id; desktop-only, never contacts a host. */
  listHostCatalogSnapshots: () => Promise<Record<string, HostRepoCatalogSnapshot>>
  add: (args: {
    path: string
    kind?: 'git' | 'folder'
    displayName?: string
  }) => Promise<{ repo: Repo } | { error: string }>
  removeForHost: (args: { repoId: string; hostId: string }) => Promise<void>
  reorder: (args: { orderedIds: string[] }) => Promise<{ status: 'applied' | 'rejected' }>
  reorderForHost: (args: {
    orderedIds: string[]
    hostId: string
  }) => Promise<{ status: 'applied' | 'rejected' }>
  update: (args: {
    repoId: string
    hostId?: ExecutionHostId
    updates: Partial<
      Pick<
        Repo,
        | 'displayName'
        | 'badgeColor'
        | 'repoIcon'
        | 'upstream'
        | 'hookSettings'
        | 'editorFormatter'
        | 'worktreeBaseRef'
        | 'worktreeBasePath'
        | 'kind'
        | 'issueSourcePreference'
        | 'defaultJiraProject'
        | 'externalWorktreeVisibilityPromptDismissedAt'
        | 'externalWorktreeInboxBaselinePaths'
        | 'importedExternalWorktreePaths'
        | 'customWorktreeVisibilitySources'
        | 'worktreeVisibilitySourcePreferences'
        | 'projectGroupId'
        | 'forkSyncMode'
        | 'agentWorkspaceTrust'
      >
    > & {
      projectGroupOrder?: number | null
      externalWorktreeVisibility?: Repo['externalWorktreeVisibility'] | null
      agentWorktreeVisibility?: Repo['agentWorktreeVisibility'] | null
      sourceControlAi?: Repo['sourceControlAi'] | null
      externalWorktreeDiscoverySuppressedAt?: Repo['externalWorktreeDiscoverySuppressedAt'] | null
      hiddenAt?: Repo['hiddenAt'] | null
      ghAccount?: GhAccountBinding | null
      workspaceCleanupPolicy?: Repo['workspaceCleanupPolicy'] | null
      browserProfileId?: string | null
    }
  }) => Promise<Repo>
  pickFolder: () => Promise<string | null>
  pickFolders: () => Promise<string[]>
  pickDirectory: () => Promise<string | null>
  clone: (args: CloneTargetArgs) => Promise<Repo>
  checkCloneTarget: (args: CloneTargetArgs) => Promise<CloneTargetCheck>
  cloneAbort: () => Promise<void>
  create: (args: {
    parentPath: string
    name: string
    kind: 'git' | 'folder'
  }) => Promise<{ repo: Repo } | RepoCreateFailure>
  isGitAvailable: () => Promise<boolean>
  getDefaultCreateProjectParent: () => Promise<string>
  onCloneProgress: OnDesktopEvent<{ phase: string; percent: number }>
  getBaseRefDefault: (args: {
    repoId: string
    hostId?: ExecutionHostId
  }) => Promise<BaseRefDefaultResult>
  searchBaseRefs: (args: BaseRefSearchArgs) => Promise<string[]>
  searchBaseRefDetails: (args: BaseRefSearchArgs) => Promise<BaseRefSearchResult[]>
  onChanged: OnDesktopSignal
}

export type ProjectsApi = {
  list: () => Promise<Project[]>
  update: (args: ProjectUpdateArgs) => Promise<Project | null>
  listHostSetups: () => Promise<ProjectHostSetup[]>
  createHostSetup: (args: ProjectHostSetupCreateArgs) => Promise<ProjectHostSetupCreateResult>
  setupExistingFolder: (args: ProjectHostSetupExistingFolderArgs) => Promise<ProjectHostSetupResult>
  updateHostSetup: (args: ProjectHostSetupUpdateArgs) => Promise<ProjectHostSetupUpdateResult>
  deleteHostSetup: (args: ProjectHostSetupDeleteArgs) => Promise<ProjectHostSetupDeleteResult>
}

export type ProjectGroupsApi = {
  checkHooks: (args: { groupId: string; background?: boolean }) => Promise<GroupHookCheckResult>
  list: () => Promise<ProjectGroup[]>
  create: (args: {
    name: string
    parentPath?: string | null
    connectionId?: string | null
    parentGroupId?: string | null
    createdFrom?: ProjectGroup['createdFrom']
  }) => Promise<ProjectGroup>
  update: (args: { groupId: string; updates: ProjectGroupUpdate }) => Promise<ProjectGroup | null>
  updateMany: (args: {
    mutations: readonly ProjectGroupMutation[]
  }) => Promise<ProjectGroup[] | null>
  delete: (args: { groupId: string }) => Promise<boolean>
  moveProject: (args: {
    projectId: string
    groupId: string | null
    order?: number
    hostId?: string
  }) => Promise<Repo | null>
  scanNested: (args: {
    path: string
    connectionId?: string
    scanId?: string
    options?: Record<string, unknown>
  }) => Promise<NestedRepoScanResult>
  cancelNestedScan: (args: { scanId: string }) => Promise<boolean>
  onNestedScanProgress: OnDesktopEvent<{ scanId: string; scan: NestedRepoScanResult }>
  importNested: (args: {
    parentPath: string
    groupName: string
    projectPaths: string[]
    connectionId?: string
    scanId?: string
    mode: ProjectGroupImportMode
  }) => Promise<ProjectGroupImportResult>
}
