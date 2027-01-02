import { workspaceMethod } from '../method-by-permission'
import {
  ActivateTab,
  SaveMarkdownTab
} from '../../../../../shared/rpc-contract/session-tabs/session-tabs-schemas-params'

export const SESSION_TAB_MARKDOWN_METHODS = [
  workspaceMethod('markdown.readTab', ActivateTab, async (params, { runtime }) =>
    runtime.readMobileMarkdownTab(params.worktree, params.tabId)
  ),
  workspaceMethod('markdown.saveTab', SaveMarkdownTab, async (params, { runtime }) =>
    runtime.saveMobileMarkdownTab(params.worktree, params.tabId, params.baseVersion, params.content)
  )
]
