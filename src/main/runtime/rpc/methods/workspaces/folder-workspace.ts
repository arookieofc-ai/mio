import { workspaceMethod } from '../method-by-permission'
import { resolveRpcWorkspaceCreatorProvenance } from '../../callers/workspace-creator-context'
import { terminalImageViewerSupported } from '../../../terminal/launch/terminal-image-viewer-env'
import { assertNotBotGroupHomeFolderWorkspace } from '../../../../bots/bot-group-runtime'
import {
  FolderWorkspaceCreate,
  FolderWorkspaceDelete,
  FolderWorkspacePathStatus,
  FolderWorkspaceUpdate
} from '../../../../../shared/rpc-contract/workspaces/folder-workspace-params'

export const FOLDER_WORKSPACE_METHODS = [
  workspaceMethod('folderWorkspace.list', null, (_params, { runtime }) => ({
    folderWorkspaces: runtime.listVisibleFolderWorkspaces()
  })),
  workspaceMethod('folderWorkspace.create', FolderWorkspaceCreate, async (params, context) => {
    const viewerSupported = terminalImageViewerSupported(context)
    return context.runtime.createFolderWorkspace({
      ...params,
      signal: context.signal,
      creatorProvenance: resolveRpcWorkspaceCreatorProvenance(context),
      ...(viewerSupported !== undefined ? { terminalImageViewerSupported: viewerSupported } : {})
    })
  }),
  workspaceMethod('folderWorkspace.update', FolderWorkspaceUpdate, async (params, { runtime }) => ({
    folderWorkspace: await runtime.updateFolderWorkspace(params.folderWorkspaceId, params.updates, {
      requireUniqueId: params.requireUniqueId
    })
  })),
  workspaceMethod('folderWorkspace.delete', FolderWorkspaceDelete, async (params, { runtime }) => {
    assertNotBotGroupHomeFolderWorkspace(runtime, params.folderWorkspaceId)
    return runtime.deleteFolderWorkspace(params.folderWorkspaceId, {
      requireUniqueId: params.requireUniqueId,
      runHooks: params.runHooks,
      allowFailedArchiveHook: params.allowFailedArchiveHook
    })
  }),
  workspaceMethod(
    'folderWorkspace.getPathStatus',
    FolderWorkspacePathStatus,
    async (params, { runtime }) => ({
      status: await runtime.getFolderWorkspacePathStatus(params)
    })
  )
]
