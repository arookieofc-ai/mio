import { useAppStore } from '@/store'
import { readRemoteBrowserPage } from './remote-browser-page-observation'

/** The session profile the page's owning workspace selected; `default` when it never chose. */
export function readRemoteBrowserSessionProfileId(
  workspaceId: string,
  browserTabId: string
): string | undefined {
  const state = useAppStore.getState()
  const page = readRemoteBrowserPage(state, workspaceId, browserTabId)
  const workspace =
    page && state.browserTabsByWorktree[page.worktreeId]?.find((tab) => tab.id === workspaceId)
  return workspace ? (workspace.sessionProfileId ?? 'default') : undefined
}
