import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'

function findTabForPresentation(
  unifiedTabsByWorktree: Record<string, Tab[]>,
  tabId: string,
  action: 'rename' | 'color'
): Tab | undefined {
  let fallback: Tab | undefined
  for (const tabs of Object.values(unifiedTabsByWorktree)) {
    for (const entry of tabs) {
      if (entry.contentType === 'terminal' && entry.entityId === tabId) {
        return entry
      }
      if (
        !fallback &&
        entry.id === tabId &&
        (entry.contentType === 'agent-session' ||
          (action === 'color' && entry.contentType === 'room'))
      ) {
        fallback = entry
      }
    }
  }
  return fallback
}

export function findRenamableUnifiedTab(
  unifiedTabsByWorktree: Record<string, Tab[]>,
  tabId: string
): Tab | undefined {
  return findTabForPresentation(unifiedTabsByWorktree, tabId, 'rename')
}

export function findColorableUnifiedTab(
  unifiedTabsByWorktree: Record<string, Tab[]>,
  tabId: string
): Tab | undefined {
  return findTabForPresentation(unifiedTabsByWorktree, tabId, 'color')
}
