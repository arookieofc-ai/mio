import { getFolderWorkspaceHostIdentity } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'

export function getRenderRowSidebarKey(row: HostSectionRow): string | null {
  switch (row.type) {
    case 'header':
    case 'imported-worktrees-card':
    case 'new-external-worktrees-inbox':
      return row.key
    case 'item':
      return row.rowKey
    case 'folder-workspace':
      return getFolderWorkspaceHostIdentity(row.folderWorkspace)
    case 'pending-creation':
      return `pending:${row.creationId}`
    case 'host-header':
      return null
  }
  return null
}
