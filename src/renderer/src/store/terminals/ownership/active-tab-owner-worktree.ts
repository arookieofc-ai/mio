import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { recordRendererCrashBreadcrumb } from '../../../diagnostics/crash-reporting/crash-breadcrumb-recorder'
import {
  getFirstTerminalTabOwnerWorktreeId,
  getTerminalTabOwnerWorktreeIds
} from './terminal-tab-owner-index'

const reportedDuplicateTabVerdicts = new Set<string>()
// Bound never-pruned verdict keys: 256 covers evidence for 128–256 duplicate tab IDs.
const MAX_REPORTED_DUPLICATE_TAB_VERDICTS = 256

/** Prefer active-worktree matches for duplicate tab IDs; arbitrary first ownership prevents activeTabId repair converging and loops React #185. */
export function resolveActiveTabOwnerWorktreeId(
  tabsByWorktree: Record<string, TerminalTab[]>,
  activeWorktreeId: string | null,
  tabId: string
): string | null {
  const firstOwnerId = getFirstTerminalTabOwnerWorktreeId(tabsByWorktree, tabId)
  if (firstOwnerId === null) {
    return null
  }
  const owners = getTerminalTabOwnerWorktreeIds(tabsByWorktree, tabId)
  const ownerCount = owners.size
  if (ownerCount === 1) {
    return firstOwnerId
  }

  // Report duplicate ownerCount after hydration. Verdict only hints at caller: repair can read changed live workspace versus rendered closure, so false covers races and deliberate background activation. Keep both verdicts in dedupe keys or coalescing erases evidence; at most two crumbs per tab ID.
  const resolvedToActiveWorktree = activeWorktreeId !== null && owners.has(activeWorktreeId)
  const verdictKey = `${tabId}:${resolvedToActiveWorktree}`
  if (
    !reportedDuplicateTabVerdicts.has(verdictKey) &&
    reportedDuplicateTabVerdicts.size < MAX_REPORTED_DUPLICATE_TAB_VERDICTS
  ) {
    reportedDuplicateTabVerdicts.add(verdictKey)
    recordRendererCrashBreadcrumb('terminal_tab_id_owned_by_multiple_worktrees', {
      ownerCount,
      resolvedToActiveWorktree
    })
  }

  return resolvedToActiveWorktree ? activeWorktreeId : firstOwnerId
}
