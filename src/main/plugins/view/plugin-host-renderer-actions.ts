import type { PluginCommandAliasActionId } from '../../../shared/plugins/contributions/plugin-command-actions'

/** What a worker's `editor.open` and `commands.run` ask of Mio's window. */
export type PluginHostRendererActions = {
  openFile(worktreeId: string, relativePath: string): Promise<void>
  runAction(action: PluginCommandAliasActionId): Promise<void>
  openFolderWorkspace(folderWorkspaceId: string): Promise<void>
}
