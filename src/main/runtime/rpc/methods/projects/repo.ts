import { REPO_CLONE_CANCEL_METHODS } from './repo-clone-cancel-methods'
import { workspaceMethod } from '../method-by-permission'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { isRepoHidden } from '../../../../../shared/project/catalog/hidden-projects'
import { resolveReplySnapshot } from '../../workspace-client-views/content-snapshot-id'
import { PROJECT_GROUP_METHODS } from './project-group-rpc-methods'
import { PROJECT_RUNTIME_METHODS } from './project-runtime-rpc-methods'
import { FOLDER_WORKSPACE_METHODS } from '../workspaces/folder-workspace'
import {
  projectRepoSearchRefsForClient,
  repoSearchRefSelectorForm
} from './repo-search-ref-projection'
import {
  RepoIssueCommandRead,
  RepoSelector,
  RepoShow
} from '../../../../../shared/rpc-contract/github/github-repo-target-params'
import { hostQualifiedRepoSelector } from '../../../workspaces/catalog/runtime-repo-selector'
import { repoHooksCheckIsBackground } from '../../../../../shared/workspace-setup/hooks/repo-hooks-check-wake'
import {
  projectRepoResultVisibilityForClient,
  projectRepoVisibilityForClient
} from '../../workspace-client-views/repo-visibility-projection'
import {
  RepoClone,
  RepoCreate,
  RepoHooksCheck,
  RepoHooksRead,
  RepoIssueCommandWrite,
  RepoList,
  RepoPath,
  RepoReorder,
  RepoSearchRefs,
  RepoSetBaseRef,
  RepoSetHidden,
  RepoSparsePresetRemove,
  RepoSparsePresetSave,
  RepoUpdate
} from '../../../../../shared/rpc-contract/projects/repo-params'
import { RepoAddRemote } from '../../../../../shared/rpc-contract/ssh/ssh-params'

export const REPO_METHODS = [
  workspaceMethod('repo.list', RepoList, (params, context) => {
    context.runtime.enrichMissingRepoGitRemoteIdentities?.()
    const reply = {
      repos: context.runtime
        .listVisibleRepos()
        .map((repo) => projectRepoVisibilityForClient(repo, context)),
      // Image icons' ids for sidebarInputs.repoIcons: a phone draws no https image itself.
      repoIconIds: context.runtime.repoIconDataUrls.idsByRepo()
    }
    return resolveReplySnapshot(reply, params.afterSnapshotId)
  }),
  ...PROJECT_RUNTIME_METHODS,
  ...PROJECT_GROUP_METHODS,
  ...FOLDER_WORKSPACE_METHODS,
  workspaceMethod('repo.sparsePresets', RepoSelector, async (params, { runtime }) => ({
    presets: await runtime.listSparsePresets(params.repo)
  })),
  workspaceMethod('repo.saveSparsePreset', RepoSparsePresetSave, async (params, { runtime }) => ({
    preset: await runtime.saveSparsePreset(params.repo, {
      ...(params.id ? { id: params.id } : {}),
      name: params.name,
      directories: params.directories
    })
  })),
  workspaceMethod(
    'repo.removeSparsePreset',
    RepoSparsePresetRemove,
    async (params, { runtime }) => {
      await runtime.removeSparsePreset(params.repo, params.presetId)
      return { removed: true }
    }
  ),
  workspaceMethod('repo.add', RepoPath, async (params, context) => ({
    repo: projectRepoVisibilityForClient(
      await context.runtime.addRepo(params.path, params.kind, undefined, params.displayName),
      context
    )
  })),
  // Use a new ssh.target-management.v1 method: old repo.add would strip the target and register the path locally.
  workspaceMethod('repo.addRemote', RepoAddRemote, async (params, context) => ({
    repo: projectRepoVisibilityForClient(await context.runtime.addSshRepo(params), context)
  })),
  workspaceMethod('repo.create', RepoCreate, async (params, context) =>
    projectRepoResultVisibilityForClient(
      await context.runtime.createRepo(params.parentPath, params.name, params.kind),
      context
    )
  ),
  // Older hosts answer method_not_found; clients then fall back to <host home>/mio/projects.
  workspaceMethod('repo.defaultCreateParent', null, (_params, { runtime }) => ({
    parentPath: runtime.getDefaultCreateProjectParent()
  })),
  workspaceMethod('repo.gitAvailable', null, async (_params, { runtime }) => ({
    available: await runtime.isGitAvailable()
  })),
  workspaceMethod('repo.clone', RepoClone, async (params, context) => ({
    repo: projectRepoVisibilityForClient(
      await context.runtime.cloneRepo(params.url, params.destination, undefined, params.folderName),
      context
    )
  })),
  ...REPO_CLONE_CANCEL_METHODS,
  workspaceMethod('repo.checkCloneTarget', RepoClone, async (params, { runtime }) => ({
    target: await runtime.checkCloneTarget(params)
  })),
  workspaceMethod('repo.show', RepoShow, async (params, context) => ({
    repo: projectRepoVisibilityForClient(
      await context.runtime.showRepo(hostQualifiedRepoSelector(params.repo, params.repoHostId)),
      context
    )
  })),
  workspaceMethod('repo.update', RepoUpdate, async (params, context) => ({
    repo: projectRepoVisibilityForClient(
      await context.runtime.updateRepo(
        params.repo,
        params.updates as Parameters<typeof context.runtime.updateRepo>[1]
      ),
      context
    )
  })),
  workspaceMethod('repo.setHidden', RepoSetHidden, async (params, context) => {
    const repo = await context.runtime.setRepoHidden(
      hostQualifiedRepoSelector(params.repo, params.repoHostId),
      params.hidden
    )
    return {
      repo: projectRepoVisibilityForClient(repo, context),
      hostId: getRepoExecutionHostId(repo),
      hidden: isRepoHidden(repo)
    }
  }),
  workspaceMethod('repo.rm', RepoSelector, async (params, { runtime }) =>
    runtime.removeProject(params.repo)
  ),
  workspaceMethod('repo.reorder', RepoReorder, async (params, { runtime }) =>
    runtime.reorderRepos(params.orderedIds)
  ),
  workspaceMethod('repo.setBaseRef', RepoSetBaseRef, async (params, context) => ({
    repo: projectRepoVisibilityForClient(
      await context.runtime.setRepoBaseRef(params.repo, params.ref),
      context
    )
  })),
  workspaceMethod('repo.baseRefDefault', RepoSelector, async (params, { runtime }) =>
    runtime.getRepoBaseRefDefault(params.repo)
  ),
  workspaceMethod(
    'repo.searchRefs',
    RepoSearchRefs,
    async (params, { runtime, clientCapabilities, signal }) =>
      projectRepoSearchRefsForClient(
        await runtime.searchRepoRefs(
          params.repo,
          params.query,
          params.limit,
          repoSearchRefSelectorForm(clientCapabilities),
          params.namespace,
          signal
        ),
        clientCapabilities
      )
  ),
  workspaceMethod('repo.hooks', RepoHooksRead, async (params, { runtime }) =>
    runtime.getRepoHooks(params.repo, { createSource: params.createSource })
  ),
  workspaceMethod('repo.hooksCheck', RepoHooksCheck, async (params, { runtime }) =>
    runtime.checkRepoHooks(params.repo, {
      background: repoHooksCheckIsBackground(params),
      createSource: params.createSource
    })
  ),
  workspaceMethod('repo.setupScriptImports', RepoSelector, async (params, { runtime }) =>
    runtime.inspectRepoSetupScriptImports(params.repo)
  ),
  workspaceMethod('repo.issueCommandRead', RepoIssueCommandRead, async (params, { runtime }) =>
    runtime.readRepoIssueCommand(params.repo, { wakeWslDistro: params.wakeWslDistro })
  ),
  workspaceMethod('repo.issueCommandWrite', RepoIssueCommandWrite, async (params, { runtime }) =>
    runtime.writeRepoIssueCommand(params.repo, params.content, {
      wakeWslDistro: params.wakeWslDistro
    })
  )
]
