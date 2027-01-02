import { workspaceMethod } from '../method-by-permission'
import { projectRepoResultVisibilityForClient } from '../../workspace-client-views/repo-visibility-projection'
import {
  ProjectHostSetupClone,
  ProjectHostSetupCreate,
  ProjectHostSetupDelete,
  ProjectHostSetupExistingFolder,
  ProjectHostSetupUpdate,
  ProjectUpdate
} from '../../../../../shared/rpc-contract/projects/project-runtime-params'

export const PROJECT_RUNTIME_METHODS = [
  workspaceMethod('project.list', null, (_params, { runtime }) => {
    runtime.enrichMissingRepoGitRemoteIdentities?.()
    return { projects: runtime.listProjects() }
  }),
  workspaceMethod('project.update', ProjectUpdate, (params, { runtime }) => ({
    project: runtime.updateProject(params.projectId, params.updates)
  })),
  workspaceMethod('projectHostSetup.list', null, (_params, { runtime }) => {
    runtime.enrichMissingRepoGitRemoteIdentities?.()
    return { setups: runtime.listVisibleProjectHostSetups() }
  }),
  workspaceMethod('projectHostSetup.create', ProjectHostSetupCreate, (params, { runtime }) => ({
    result: runtime.createProjectHostSetup(params)
  })),
  workspaceMethod(
    'projectHostSetup.setupExistingFolder',
    ProjectHostSetupExistingFolder,
    async (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        await context.runtime.setupProjectExistingFolder(params),
        context
      )
    })
  ),
  workspaceMethod('projectHostSetup.clone', ProjectHostSetupClone, async (params, context) => ({
    result: projectRepoResultVisibilityForClient(
      await context.runtime.setupProjectClone(params),
      context
    )
  })),
  workspaceMethod('projectHostSetup.update', ProjectHostSetupUpdate, async (params, context) => ({
    result: projectRepoResultVisibilityForClient(
      await context.runtime.updateProjectHostSetup(params),
      context
    )
  })),
  workspaceMethod('projectHostSetup.delete', ProjectHostSetupDelete, (params, context) => ({
    result: projectRepoResultVisibilityForClient(
      context.runtime.deleteProjectHostSetup(params),
      context
    )
  }))
]
