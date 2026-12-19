import type { RuntimeStore } from './runtime-store-contract'
import type { RuntimeResolvedWorktreeCache } from '../workspaces/catalog/runtime-resolved-worktree-cache'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import type { TerminalAgentWorkspaceLabels } from '../push/notifications/terminal-agent-phone-push'

type WorkspaceLabelDependencies = {
  store: RuntimeStore | null
  tabs: { get(tabId: string): { worktreeId?: string; title?: string | null } | undefined }
  agentTransitions: { latestRow(paneKey: string): { agentType?: string } | null }
  resolvedWorktrees: RuntimeResolvedWorktreeCache
}

export function readRuntimeTerminalAgentWorkspaceLabels(
  deps: WorkspaceLabelDependencies,
  worktreeId: string,
  paneKey: string
): TerminalAgentWorkspaceLabels {
  const tabId = parsePaneKey(paneKey)?.tabId
  const fallback =
    (tabId ? deps.tabs.get(tabId)?.title?.trim() : undefined) ||
    deps.agentTransitions.latestRow(paneKey)?.agentType ||
    'workspace'
  const scope = parseWorkspaceKey(worktreeId)
  if (scope?.type === 'folder') {
    const folder = deps.store?.getFolderWorkspaces?.().find((f) => f.id === scope.folderWorkspaceId)
    const group = folder
      ? deps.store?.getProjectGroups?.().find((item) => item.id === folder.projectGroupId)
      : undefined
    return { repoLabel: group?.name, worktreeLabel: folder?.name || fallback }
  }
  const id = scope?.type === 'worktree' ? scope.worktreeId : worktreeId
  const listed = deps.resolvedWorktrees.peek()?.worktrees.find((item) => item.id === id)
  const meta = listed ? undefined : deps.store?.getWorktreeMeta(id)
  const repoId = listed?.repoId ?? (meta ? getRepoIdFromWorktreeId(id) : undefined)
  const repo = repoId ? deps.store?.getRepo(repoId) : undefined
  return {
    repoLabel: repo?.displayName,
    worktreeLabel: listed?.displayName || listed?.branch || meta?.displayName || fallback
  }
}
