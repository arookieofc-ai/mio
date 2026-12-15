import type { AppState } from '../../types'

export function focusedTabSelectionKey(
  state: Pick<AppState, 'activeWorktreeId' | 'activeGroupIdByWorktree' | 'groupsByWorktree'>,
  worktreeId: string
): string {
  const activeGroupId = state.activeGroupIdByWorktree[worktreeId] ?? ''
  const activeTabId =
    state.groupsByWorktree[worktreeId]?.find((group) => group.id === activeGroupId)?.activeTabId ??
    ''
  return `${state.activeWorktreeId ?? ''}|${activeGroupId}|${activeTabId}`
}
