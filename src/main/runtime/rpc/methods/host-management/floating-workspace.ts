import {
  ensureDefaultFloatingWorkspacePath,
  resolveFloatingMarkdownDocument,
  resolveFloatingTerminalCwd,
  trustFloatingWorkspaceDirectory
} from '../../../../ipc/worktrees/floating-workspace-directory'
import {
  HostFloatingGetTerminalCwdParams,
  HostFloatingResolveMarkdownDocumentParams,
  HostFloatingTrustDirectoryParams
} from '../../../../../shared/rpc-contract/host-management/floating-workspace-params'
import { settingsWriteMethod, workspaceMethod } from '../method-by-permission'

export const FLOATING_WORKSPACE_METHODS = [
  workspaceMethod(
    'host.floating.getTerminalCwd',
    HostFloatingGetTerminalCwdParams,
    (params, { runtime }) => resolveFloatingTerminalCwd(runtime.requireStore(), params)
  ),
  workspaceMethod('host.floating.getMarkdownDirectory', null, () =>
    ensureDefaultFloatingWorkspacePath()
  ),
  workspaceMethod(
    'host.floating.resolveMarkdownDocument',
    HostFloatingResolveMarkdownDocumentParams,
    (params) => resolveFloatingMarkdownDocument(params.filePath, params.directory)
  ),
  settingsWriteMethod(
    'host.floating.trustDirectory',
    HostFloatingTrustDirectoryParams,
    async (params, { runtime }) => {
      await trustFloatingWorkspaceDirectory(runtime.requireStore(), params.dirPath)
    }
  )
]
