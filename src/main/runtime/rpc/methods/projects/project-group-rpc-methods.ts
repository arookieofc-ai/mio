import { workspaceMethod } from '../method-by-permission'
import { projectRepoVisibilityForClient } from '../../workspace-client-views/repo-visibility-projection'
import {
  ProjectGroupHooksCheck,
  ProjectGroupCreate,
  ProjectGroupImportNested,
  ProjectGroupMoveProject,
  ProjectGroupScanNested,
  ProjectGroupSelector,
  ProjectGroupUpdate,
  ProjectGroupUpdateMany
} from '../../../../../shared/rpc-contract/projects/repo-params'

export const PROJECT_GROUP_METHODS = [
  workspaceMethod('projectGroup.checkHooks', ProjectGroupHooksCheck, (params, { runtime }) =>
    runtime.checkProjectGroupHooks(params.groupId, { background: params.background })
  ),
  workspaceMethod('projectGroup.list', null, (_params, { runtime }) => ({
    groups: runtime.listVisibleProjectGroups()
  })),
  workspaceMethod('projectGroup.create', ProjectGroupCreate, async (params, { runtime }) => ({
    group: await runtime.createProjectGroup(params)
  })),
  workspaceMethod('projectGroup.update', ProjectGroupUpdate, async (params, { runtime }) => ({
    group: await runtime.updateProjectGroup(params.groupId, params.updates)
  })),
  workspaceMethod('projectGroup.delete', ProjectGroupSelector, async (params, { runtime }) =>
    runtime.deleteProjectGroup(params.groupId)
  ),
  workspaceMethod(
    'projectGroup.updateMany',
    ProjectGroupUpdateMany,
    async (params, { runtime }) => ({
      groups: await runtime.updateProjectGroups(params.mutations)
    })
  ),
  workspaceMethod('projectGroup.moveProject', ProjectGroupMoveProject, async (params, context) => ({
    repo: projectRepoVisibilityForClient(
      await context.runtime.moveProjectToGroup(
        params.repo,
        params.groupId ?? null,
        params.order,
        params.connectionId
      ),
      context
    )
  })),
  workspaceMethod('projectGroup.scanNested', ProjectGroupScanNested, async (params, { runtime }) =>
    runtime.scanNestedRepos(params.path)
  ),
  workspaceMethod(
    'projectGroup.importNested',
    ProjectGroupImportNested,
    async (params, { runtime }) => runtime.importNestedRepos(params)
  )
]
