import { workspaceMethod } from '../method-by-permission'
import { RepositoryCloneCancelled } from '../../../repositories/repository-clone-operations'
import {
  RepoCloneCancel,
  RepoCloneCancellable
} from '../../../../../shared/rpc-contract/projects/repo-params'
import { projectRepoVisibilityForClient } from '../../workspace-client-views/repo-visibility-projection'

export const REPO_CLONE_CANCEL_METHODS = [
  workspaceMethod('repo.cloneCancellable', RepoCloneCancellable, async (params, context) => {
    if (!context.pairedDeviceId) {
      throw new Error('authenticated_device_identity_missing')
    }
    try {
      const repo = await context.runtime.cloneRepoForDevice(
        context.pairedDeviceId,
        params.operationId,
        params.url,
        params.destination,
        params.folderName
      )
      return { repo: projectRepoVisibilityForClient(repo, context) }
    } catch (error) {
      if (error instanceof RepositoryCloneCancelled) {
        return { cancelled: true }
      }
      throw error
    }
  }),
  workspaceMethod('repo.cloneCancel', RepoCloneCancel, async (params, context) => {
    if (!context.pairedDeviceId) {
      throw new Error('authenticated_device_identity_missing')
    }
    const outcome = await context.runtime.cancelRepoCloneForDeviceWithOutcome(
      context.pairedDeviceId,
      params.operationId
    )
    return {
      cancelled: outcome === 'cancelled',
      outcome
    }
  })
] as const
