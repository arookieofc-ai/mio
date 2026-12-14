import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { getFirstTerminalTabLocation } from './terminal-tab-owner-index'

/** Recovery/remount/budget/native-chat guards must all use terminal rows; unified-index gaps previously erased each remount’s budget and defeated its cap (b5cfc6ca). */
export function locateTerminalTab(
  tabsByWorktree: Readonly<Record<string, readonly TerminalTab[]>>,
  tabId: string
): { worktreeId: string; index: number; tab: TerminalTab } | null {
  return getFirstTerminalTabLocation(tabsByWorktree, tabId)
}
