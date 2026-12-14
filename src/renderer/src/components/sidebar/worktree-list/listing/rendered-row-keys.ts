import { getRenderRowSidebarKey } from './sidebar-reveal-row-key'
import { folderWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'

export function hasRenderedSidebarRowKey(
  sectionRows: readonly HostSectionRow[],
  rowKey: string
): boolean {
  for (let i = 0; i < sectionRows.length; i += 1) {
    const row = sectionRows[i]
    const key = getRenderRowSidebarKey(row)
    if (
      (key != null && key === rowKey) ||
      (row.type === 'folder-workspace' && folderWorkspaceKey(row.folderWorkspace.id) === rowKey)
    ) {
      return true
    }
  }
  return false
}
