import { workspaceMethod } from '../method-by-permission'
import { RepoIconDataUrlsParams } from '../../../../../shared/sidebar-list/catalog/repo-icon-data-urls-contract'

// In every build: the phone's legacy list reads icons by the ids repo.list carries.
export const SIDEBAR_REPO_ICON_METHODS = [
  workspaceMethod('sidebarInputs.repoIcons', RepoIconDataUrlsParams, async ({ ids }, { runtime }) =>
    runtime.repoIconDataUrls.read(ids)
  )
]
