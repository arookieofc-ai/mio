// Honor explicit server `navigationIntent: 'follow'` in the layout-owning renderer that draws a frame-drawn workspace.

import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { buildFrameDrawnTabSelectionPatch } from '@/store/slices/tabs/frame-drawn-follow-selection'
import type { WebSessionTabsSyncState } from '../state'
import { isWebSessionTabsWorktreeRemovalFrame } from '../tracking/session-tabs-inventory-absence'
import {
  clearPendingFrameDrawnFollow,
  recordPendingFrameDrawnFollow,
  resolveFrameDrawnFollowTab,
  toFrameDrawnFollowTarget,
  workspaceFollowSelectionKey
} from './frame-drawn-follow-intent'
import { isServerFrameDrawnWorkspace } from './frame-drawn-server-workspace-set'

export function buildFrameDrawnWorkspaceFollowPatch(
  state: WebSessionTabsSyncState,
  snapshot: RuntimeMobileSessionTabsResult,
  environmentId: string,
  worktreeId: string
): Partial<WebSessionTabsSyncState> {
  if (
    snapshot.navigationIntent !== 'follow' ||
    isWebSessionTabsWorktreeRemovalFrame(snapshot) ||
    !snapshot.activeTabId ||
    !isServerFrameDrawnWorkspace(environmentId, worktreeId)
  ) {
    return {}
  }
  const followTab = snapshot.tabs.find((tab) => tab.id === snapshot.activeTabId) ?? null
  if (!followTab) {
    return {}
  }
  const target = toFrameDrawnFollowTarget(followTab)
  const desktopTab = resolveFrameDrawnFollowTab(state, worktreeId, environmentId, target)
  if (desktopTab) {
    clearPendingFrameDrawnFollow(worktreeId)
    return buildFrameDrawnTabSelectionPatch(
      state,
      worktreeId,
      desktopTab,
      target.kind === 'terminal' ? target.leafId : undefined
    )
  }
  // Why: session.tabs follow can arrive before the layout frame that draws a newly created tab.
  recordPendingFrameDrawnFollow({
    environmentId,
    worktreeId,
    target,
    selection: workspaceFollowSelectionKey(state, worktreeId),
    recordedAt: Date.now()
  })
  return {}
}
