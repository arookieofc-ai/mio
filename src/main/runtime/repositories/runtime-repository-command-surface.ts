import type { Repo } from '../../../shared/repository/repo-types'
import { bindCommandMethods } from '../construction/bind-runtime-command-methods'
import type { RuntimeHostedReviewCommands } from '../integrations/reviews/runtime-hosted-review-commands'
import type { RuntimeGitHubRepositoryQueryCommands } from '../integrations/github/runtime-github-repository-query-commands'
import type { RuntimeRepositoryHooksCommands } from './runtime-repository-hooks-commands'
import type { RuntimeRepositoryIssueCommand } from './runtime-repository-issue-command'
import type { RuntimeNestedRepoImport } from './runtime-nested-repo-import'
import type { RuntimeProjectGroupController } from './runtime-project-group-controller'
import type { RuntimeProjectHostSetupController } from './runtime-project-host-setup-controller'
import type { RuntimeRepositoryForkBackfill } from './runtime-repository-fork-backfill'
import type { RuntimeRepositoryCloneController } from './runtime-repository-clone-controller'
import type { RuntimeRepositoryRefQueries } from './runtime-repository-ref-queries'
import type { RuntimeRepositoryRegistrationController } from './runtime-repository-registration-controller'
import type { RuntimeRepositorySettingsController } from './runtime-repository-settings-controller'
import type { RuntimeRepositorySparsePresets } from './runtime-repository-sparse-presets'
import type { RuntimeServerEnvironmentCommands } from '../files/server-browse/runtime-server-environment-commands'

const HOSTED_REVIEW_METHODS = [
  'getRepoSlug',
  'getRepoUpstream',
  'getRepoPRForBranch',
  'getHostedReviewForBranch',
  'getHostedReviewCreationEligibility',
  'createHostedReview',
  'createStackedHostedReview'
] as const

const GITHUB_REPOSITORY_QUERY_METHODS = [
  'listRepoWorkItems',
  'listRepoWorkItemsBatch',
  'listRepoIssues',
  'getRepoWorkItem',
  'getRepoWorkItemByOwnerRepo',
  'getRepoWorkItemDetails',
  'countRepoWorkItems',
  'getRepoIssueSource',
  'listRepoLabels',
  'listRepoAssignableUsers',
  'getGitHubRateLimit',
  'listGitHubBindableAccounts',
  'validateGitHubAccountBinding'
] as const

const REPOSITORY_HOOK_METHODS = [
  'getRepoHooks',
  'checkRepoHooks',
  'inspectRepoSetupScriptImports'
] as const

type RuntimeRepositoryCommandOwners = {
  projectHostSetups: RuntimeProjectHostSetupController
  projectGroups: RuntimeProjectGroupController
  nestedRepoImport: RuntimeNestedRepoImport
  serverEnvironment: RuntimeServerEnvironmentCommands
  repositorySparsePresets: RuntimeRepositorySparsePresets
  repositoryRegistrations: RuntimeRepositoryRegistrationController
  repositoryClones: RuntimeRepositoryCloneController
  repositorySettings: RuntimeRepositorySettingsController
  repositoryRefQueries: RuntimeRepositoryRefQueries
  hostedReviews: Pick<RuntimeHostedReviewCommands, (typeof HOSTED_REVIEW_METHODS)[number]>
  gitHubRepositoryQueries: Pick<
    RuntimeGitHubRepositoryQueryCommands,
    (typeof GITHUB_REPOSITORY_QUERY_METHODS)[number]
  >
  repositoryHooks: Pick<RuntimeRepositoryHooksCommands, (typeof REPOSITORY_HOOK_METHODS)[number]>
  repositoryIssueCommand: Pick<RuntimeRepositoryIssueCommand, 'read' | 'write'>
}

export type RuntimeRepositoryCommandSurface = ReturnType<typeof bindRepositoryCommands>

export function installRuntimeRepositoryCommandSurface(
  target: RuntimeRepositoryCommandSurface & {
    readonly repositoryForkBackfill: RuntimeRepositoryForkBackfill
  },
  owners: RuntimeRepositoryCommandOwners
): void {
  Object.assign(target, bindRepositoryCommands(target, owners))
}

function bindRepositoryCommands(
  target: { readonly repositoryForkBackfill: RuntimeRepositoryForkBackfill },
  owners: RuntimeRepositoryCommandOwners
) {
  const {
    projectHostSetups: host,
    projectGroups: groups,
    nestedRepoImport: nested,
    serverEnvironment: server,
    repositorySparsePresets: sparse,
    repositoryRegistrations: registrations,
    repositoryClones: clones,
    repositorySettings: settings,
    repositoryRefQueries: refs,
    hostedReviews: reviews,
    gitHubRepositoryQueries: queries,
    repositoryHooks: hooks,
    repositoryIssueCommand: issueCommand
  } = owners

  const enqueueForkBackfill =
    <Args extends unknown[]>(fn: (...args: Args) => Promise<Repo>) =>
    async (...args: Args): Promise<Repo> => {
      const repo = await fn(...args)
      void target.repositoryForkBackfill.enqueue([repo])
      return repo
    }

  const createRepo: typeof registrations.create = async (...args) => {
    const result = await registrations.create(...args)
    if ('repo' in result) {
      void target.repositoryForkBackfill.enqueue([result.repo])
    }
    return result
  }

  return {
    listProjects: host.listProjects.bind(host),
    updateProject: host.updateProject.bind(host),
    listVisibleProjectHostSetups: host.listVisibleSetups.bind(host),
    createProjectHostSetup: host.createSetup.bind(host),
    setupProjectExistingFolder: host.setupExistingFolder.bind(host),
    setupProjectClone: host.setupClone.bind(host),
    addSshRepo: host.addSshRepo.bind(host),
    updateProjectHostSetup: host.updateSetup.bind(host),
    deleteProjectHostSetup: host.deleteSetup.bind(host),
    listProjectGroups: groups.listGroups.bind(groups),
    listFolderWorkspaces: groups.listFolderWorkspaces.bind(groups),
    listVisibleProjectGroups: groups.listVisibleGroups.bind(groups),
    listVisibleFolderWorkspaces: groups.listVisibleFolderWorkspaces.bind(groups),
    checkProjectGroupHooks: groups.checkGroupHooks.bind(groups),
    createProjectGroup: groups.createGroup.bind(groups),
    updateProjectGroup: groups.updateGroup.bind(groups),
    updateProjectGroups: groups.updateGroups.bind(groups),
    deleteProjectGroup: groups.deleteGroup.bind(groups),
    moveProjectToGroup: groups.moveProject.bind(groups),
    createFolderWorkspace: groups.createFolderWorkspace.bind(groups),
    getFolderWorkspacePathStatus: groups.getFolderPathStatus.bind(groups),
    updateFolderWorkspace: groups.updateFolderWorkspace.bind(groups),
    deleteFolderWorkspace: groups.deleteFolderWorkspace.bind(groups),
    scanNestedRepos: nested.scan.bind(nested),
    importNestedRepos: nested.import.bind(nested),
    browseServerDir: server.browseDirectory.bind(server),
    isGitAvailable: server.isGitAvailable.bind(server),
    listSparsePresets: sparse.list.bind(sparse),
    saveSparsePreset: sparse.save.bind(sparse),
    removeSparsePreset: sparse.remove.bind(sparse),
    addRepo: enqueueForkBackfill(registrations.add.bind(registrations)),
    createRepo,
    getDefaultCreateProjectParent: registrations.defaultCreateParent.bind(registrations),
    cloneRepo: enqueueForkBackfill(clones.clone.bind(clones)),
    cloneRepoForDevice: enqueueForkBackfill(clones.cloneForDevice.bind(clones)),
    cancelRepoCloneForDeviceWithOutcome: clones.cancelForDeviceWithOutcome.bind(clones),
    checkCloneTarget: clones.checkTarget.bind(clones),
    showRepo: settings.show.bind(settings),
    setRepoBaseRef: settings.setBaseRef.bind(settings),
    updateRepo: settings.update.bind(settings),
    setRepoHidden: settings.setHidden.bind(settings),
    removeProject: settings.remove.bind(settings),
    reorderRepos: settings.reorder.bind(settings),
    getRepoBaseRefDefault: refs.getDefault.bind(refs),
    ...bindCommandMethods(reviews, HOSTED_REVIEW_METHODS),
    ...bindCommandMethods(queries, GITHUB_REPOSITORY_QUERY_METHODS),
    ...bindCommandMethods(hooks, REPOSITORY_HOOK_METHODS),
    readRepoIssueCommand: issueCommand.read.bind(issueCommand),
    writeRepoIssueCommand: issueCommand.write.bind(issueCommand)
  }
}
