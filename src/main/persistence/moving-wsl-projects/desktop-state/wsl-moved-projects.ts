import type { WslMovedProject } from '../../../../shared/wsl-move/wsl-moved-project'
import type { Store } from '../../loading-store/store'
import { isLocalWslMoveRow, wslMoveHostDistro } from '../quiescence/wsl-move-scope-guard'

export function listWslMovedProjects(
  store: Pick<Store, 'getRepos' | 'getFolderWorkspaces'>
): WslMovedProject[] {
  const moved: WslMovedProject[] = []
  for (const repo of store.getRepos()) {
    const distro = isLocalWslMoveRow(repo) ? wslMoveHostDistro({ repoId: repo.id }) : null
    if (distro) {
      const { id, displayName, path } = repo
      moved.push({ kind: 'repo', id, displayName, path, distro })
    }
  }
  for (const folder of store.getFolderWorkspaces()) {
    const distro = isLocalWslMoveRow(folder)
      ? wslMoveHostDistro({ folderWorkspaceId: folder.id })
      : null
    if (distro) {
      moved.push({
        kind: 'folder',
        id: folder.id,
        displayName: folder.name,
        path: folder.folderPath,
        distro
      })
    }
  }
  return moved
}
