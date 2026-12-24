import { toast } from 'sonner'
import {
  canMoveNativeChatPaneDraft,
  moveNativeChatPaneDraft,
  trackPaneDraftMove
} from '@/components/native-chat/drafts/native-chat-composer-draft-move'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import { makePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import type { TerminalLeafMoveRequest } from '../../../../../../shared/workspace-layout/terminal-topology/terminal-leaf-move'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'

/** A dropped reply can precede the committed frame; five seconds is longer than any local round trip. */
const PANE_MOVE_FRAME_WAIT_TIMEOUT_MS = 5_000

const movingLeaves = new Set<string>()

/** Both kinds of tab drop must wait for the previous transfer of the same pane to settle. */
export function holdPaneTabMove(
  state: Pick<AppState, 'terminalLayoutsByTabId'>,
  worktreeId: string,
  tabId: string,
  leafId: string,
  livePtyId: string | null | undefined
): ((outcome?: 'unconfirmed' | 'refused') => void) | null {
  if (movingLeaves.has(leafId)) {
    return null
  }
  const paneKey = makePaneKey(tabId, leafId)
  const layout = state.terminalLayoutsByTabId[tabId]
  if (!canMoveNativeChatPaneDraft(paneKey, layout?.chatLeafId === leafId)) {
    toast.error(
      translate(
        'terminal.paneMove.draftsUnavailable',
        'This pane can only move once Mio has loaded saved chat drafts.'
      )
    )
    return null
  }
  movingLeaves.add(leafId)
  const host = useAppStore
    .getState()
    .unifiedTabsByWorktree[worktreeId]?.find(
      (tab) => tab.contentType === 'terminal' && tab.entityId === tabId
    )?.executionHostId
  const done = trackPaneDraftMove(
    paneKey,
    worktreeId,
    livePtyId ?? layout?.ptyIdsByLeafId?.[leafId],
    host
  )
  return (outcome) => {
    movingLeaves.delete(leafId)
    done?.(outcome)
  }
}

export function reportUnconfirmedPaneMove(): void {
  toast.warning(
    translate(
      'terminal.paneMove.unconfirmed',
      "Mio couldn't confirm the pane move. Check your tabs before trying again."
    )
  )
}

/** A dropped reply can precede the committed frame. Wait for the exact binding without replaying the move. */
export function waitForMovedPane(args: {
  worktreeId: string
  sourceTabId: string
  targetTabId?: string
  leafId: string
  ptyId: string | null
}): Promise<TerminalTab | null> {
  const { worktreeId, sourceTabId, targetTabId, leafId, ptyId } = args
  if (!ptyId) {
    return Promise.resolve(null)
  }
  const hostOf = (tabId: string) =>
    useAppStore
      .getState()
      .unifiedTabsByWorktree[worktreeId]?.find(
        (tab) => tab.contentType === 'terminal' && tab.entityId === tabId
      )?.executionHostId
  const sourceHost = hostOf(sourceTabId)
  const find = () => {
    const state = useAppStore.getState()
    return state.tabsByWorktree[worktreeId]?.find(
      ({ id }) =>
        id !== sourceTabId &&
        (!targetTabId || id === targetTabId) &&
        state.terminalLayoutsByTabId[id]?.ptyIdsByLeafId?.[leafId] === ptyId &&
        // A binding of the same terminal on another host is a different pane, not this move.
        hostOf(id) === sourceHost
    )
  }
  const arrived = find()
  if (arrived) {
    return Promise.resolve(arrived)
  }
  return new Promise((resolve) => {
    const finish = (tab: TerminalTab | null) => {
      unsubscribe()
      clearTimeout(timer)
      resolve(tab)
    }
    // Mio's store subscribes whole-state; the listener bails until both maps settle.
    const unsubscribe = useAppStore.subscribe(() => {
      const tab = find()
      if (tab) {
        finish(tab)
      }
    })
    const timer = setTimeout(() => finish(find() ?? null), PANE_MOVE_FRAME_WAIT_TIMEOUT_MS)
  })
}

/** A lost reply's frame decides: the target tab is already drawn, so only follow it. */
export async function adoptMovedPane(
  request: TerminalLeafMoveRequest,
  setActiveTab: (tabId: string) => void
): Promise<TerminalTab | 'unconfirmed'> {
  const { worktreeId, sourceTabId, leafId, ptyId } = request
  const tab = await waitForMovedPane({ worktreeId, sourceTabId, leafId, ptyId })
  if (!tab) {
    return 'unconfirmed'
  }
  moveNativeChatPaneDraft({ ...request, targetTabId: tab.id })
  const state = useAppStore.getState()
  if (state.activeWorktreeId === worktreeId && state.activeTabId === sourceTabId) {
    setActiveTab(tab.id)
  }
  return tab
}
