import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { paneTabHost } from '@/components/native-chat/drafts/native-chat-pane-draft-moves'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { WindowRefusalCode } from '@/runtime/workspace-layout/commands/layout-apply-send'
import { sendLayoutCommandToOwner } from '@/runtime/workspace-layout/commands/layout-owner-command'
import { expectPaneToMountFocused } from '@/runtime/workspace-layout/intents/layout-owner-pane-intents'
import { useAppStore } from '@/store/index'
import type { PaneSide } from '../../../../../../shared/workspace-layout/terminal-topology/terminal-pane-tree'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { createPaneTabPreview } from './terminal-pane-tab-preview'
import {
  holdPaneTabMove,
  reportUnconfirmedPaneMove,
  waitForMovedPane
} from './pending-pane-tab-move'

/** Main changes both trees in one write. Never fall back to creating or closing a tab on refusal. */
export function moveTerminalPaneToTab(args: {
  source: Tab
  target: Tab
  leafId: string
  ptyId: string
  targetLeafId: string
  side: PaneSide
  preview: ReturnType<typeof createPaneTabPreview>
}): void {
  const { source, target, leafId, ptyId, targetLeafId, side } = args
  const { worktreeId } = source
  const release = holdPaneTabMove(
    useAppStore.getState(),
    worktreeId,
    source.entityId,
    leafId,
    ptyId
  )
  if (!release) {
    args.preview.restore()
    return
  }
  const forget = expectPaneToMountFocused(target.entityId, leafId)
  args.preview.commit(target, forget)
  const accept = () => {
    const state = useAppStore.getState()
    const layout = state.terminalLayoutsByTabId[target.entityId]
    if (
      layout?.ptyIdsByLeafId?.[leafId] !== ptyId ||
      paneTabHost(state, worktreeId, target.entityId) !==
        (source.executionHostId ?? LOCAL_EXECUTION_HOST_ID)
    ) {
      return false
    }
    release()
    if (
      !args.preview.confirm() ||
      state.activeWorktreeId !== worktreeId ||
      state.activeTabId !== target.entityId
    ) {
      forget()
      return true
    }
    if (layout.activeLeafId !== leafId) {
      useAppStore.getState().setTabLayout(target.entityId, { ...layout, activeLeafId: leafId })
    }
    useAppStore.getState().activateTab(target.id, { worktreeId, recordFocus: true })
    return true
  }
  // A successful reply can precede its frame if the layout stream was interrupted.
  const follow = () => {
    if (accept()) {
      return
    }
    void waitForMovedPane({
      worktreeId,
      sourceTabId: source.entityId,
      targetTabId: target.entityId,
      leafId,
      ptyId
    }).then(() => {
      if (!accept()) {
        release('unconfirmed')
        forget()
        args.preview.restore()
        reportUnconfirmedPaneMove()
      }
    })
  }
  const refused = (code?: WindowRefusalCode) => {
    if (code === 'call_failed') {
      follow()
      return
    }
    // The pane stays in this tab, so its pending draft must not follow it later.
    release('refused')
    forget()
    args.preview.restore()
    toast.error(translate('terminal.paneMove.toTabFailed', "Couldn't move the pane into this tab."))
  }
  const sent = sendLayoutCommandToOwner(
    worktreeId,
    {
      type: 'movePaneToTab',
      tabId: source.id,
      leafId,
      expectedPtyId: ptyId,
      targetTabId: target.id,
      targetLeafId,
      side
    },
    {
      refused,
      asToday: refused,
      apply: follow
    }
  )
  if (!sent) {
    refused()
  }
}
