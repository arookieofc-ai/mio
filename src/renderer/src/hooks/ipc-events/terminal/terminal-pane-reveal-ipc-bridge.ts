import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { activateTerminalTabOnOwner } from '@/lib/workspace/tabs/terminal-tab-owner-activation'
import { resolveWebSessionVisibleTabId } from '@/runtime/web-session-tabs-sync/navigation/web-session-focus-intent'
import { findTabByIdOrChatAlias } from '../../../../../shared/agent-session/view/structured-agent-session-tab'
import {
  isStructuredAgentSessionHostTabId,
  isReopenedChatTabId
} from '../../../../../shared/agent-session/view/structured-agent-session-host-tab-id'
import {
  collectTerminalLayoutPaneLeafIds,
  resolveRootlessTerminalLayoutLeafId
} from '../../../../../shared/workspace-layout/terminal-topology/terminal-pane-tree'
import { runtimeEnvironmentIdUnlessTwin } from '@/lib/workspace/ownership/resolve-owner'
import { useAppStore } from '../../../store/index'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type {
  TerminalPaneRevealTarget,
  TerminalPaneRevealReply,
  TerminalPaneRevealRequest
} from '../../../../../shared/workspace-layout/terminal-surfaces/terminal-pane-reveal'
import { resolveLocalTabIdForHostSessionTab } from '@/runtime/web-session-tabs-sync/identity/tracking-mappings'
import {
  isWebTerminalSurfaceTabId,
  toWebTerminalSurfaceTabId
} from '../../../../../shared/workspace-layout/terminal-surface-id'

/** Map host terminal IDs to prefixed client mirrors before reveal; leaf IDs remain stable. */
function toWindowTabId(target: TerminalPaneRevealTarget): string {
  const host = parseExecutionHostId(target.executionHostId)
  const environmentId = host
    ? host.kind === 'runtime'
      ? host.environmentId
      : null
    : // Why: reveal only focuses a tab; a twin keeps the id the caller named.
      runtimeEnvironmentIdUnlessTwin(useAppStore.getState(), target.worktreeId)
  if (isStructuredAgentSessionHostTabId(target.tabId) || isReopenedChatTabId(target.tabId)) {
    return target.tabId
  }
  if (environmentId) {
    const mapped = resolveLocalTabIdForHostSessionTab({
      environmentId,
      worktreeId: target.worktreeId,
      hostTabId: target.tabId
    })
    if (mapped) {
      return mapped
    }
  }
  return environmentId && !isWebTerminalSurfaceTabId(target.tabId)
    ? toWebTerminalSurfaceTabId(target.tabId)
    : target.tabId
}

let pending: { requestId: string; cancel: () => void } | undefined

export function cancelDesktopReveal(requestId?: string): void {
  if (!requestId || pending?.requestId === requestId) {
    pending?.cancel()
  }
}

function visibleTarget(target: TerminalPaneRevealTarget): (() => boolean) | undefined {
  const state = useAppStore.getState()
  const { worktreeId, leafId } = target
  const id = toWindowTabId(target)
  const tabs = state.unifiedTabsByWorktree[worktreeId]
  const tab =
    findTabByIdOrChatAlias(tabs, id) ??
    tabs?.find((item) => item.contentType === 'terminal' && item.entityId === id)
  if (!tab) {
    return
  }
  if (tab.contentType === 'agent-session') {
    return () => {
      state.focusGroup(worktreeId, tab.groupId)
      state.activateTab(tab.id, { worktreeId, recordFocus: false })
      state.setActiveTabType('agent-session', worktreeId)
      return resolveWebSessionVisibleTabId(useAppStore.getState(), worktreeId) === tab.id
    }
  }
  if (tab.contentType !== 'terminal') {
    return
  }
  const terminalId = tab.entityId
  const layout = state.terminalLayoutsByTabId[terminalId]
  if (
    leafId &&
    (!layout ||
      !(layout.root
        ? collectTerminalLayoutPaneLeafIds(layout).includes(leafId)
        : resolveRootlessTerminalLayoutLeafId(layout) === leafId))
  ) {
    return
  }
  return () => {
    activateTabAndFocusPane(terminalId, leafId, {
      flashFocusedPane: true,
      collapseExpandedPane: true
    })
    return resolveWebSessionVisibleTabId(useAppStore.getState(), worktreeId) === tab.id
  }
}

// A newly launched tab can arrive on the next host snapshot. Stop following as soon as the user navigates.
function waitForDesktopTarget(
  target: TerminalPaneRevealRequest,
  expiresAt: number
): Promise<boolean> {
  const { worktreeId, requestId } = target
  const initial = resolveWebSessionVisibleTabId(useAppStore.getState(), worktreeId)
  return new Promise<boolean>((resolve, reject) => {
    const cancel = () => finish(false)
    const timer = setTimeout(cancel, Math.max(0, expiresAt - Date.now()))
    const unsubscribe = useAppStore.subscribe(check)
    function dispose(): void {
      clearTimeout(timer)
      unsubscribe()
      if (pending?.requestId === requestId) {
        pending = undefined
      }
    }
    function finish(result: boolean): void {
      dispose()
      resolve(result)
    }
    function check(): void {
      try {
        const state = useAppStore.getState()
        if (Date.now() >= expiresAt || state.activeWorktreeId !== worktreeId) {
          return cancel()
        }
        const activate = visibleTarget(target)
        const selected = resolveWebSessionVisibleTabId(state, worktreeId)
        if (selected !== initial && selected && selected !== toWindowTabId(target)) {
          return cancel()
        }
        if (activate) {
          dispose()
          resolve(activate())
        }
      } catch (error) {
        dispose()
        reject(error)
      }
    }
    pending = { requestId, cancel }
    check()
  })
}

export async function revealDesktopTarget(
  target: TerminalPaneRevealRequest
): Promise<TerminalPaneRevealReply> {
  const { requestId, worktreeId, executionHostId, leafId } = target
  const expiresAt = Math.min(target.expiresAt ?? Infinity, Date.now() + 5000)
  if (Date.now() >= expiresAt) {
    return { requestId, revealed: false }
  }
  cancelDesktopReveal()
  try {
    const activated = activateAndRevealWorkspace(
      worktreeId,
      executionHostId ? { executionHostId } : undefined
    )
    if (activated === false) {
      return { requestId, revealed: false }
    }
    const host = parseExecutionHostId(executionHostId)
    const tabId = toWindowTabId(target)
    if (!isStructuredAgentSessionHostTabId(tabId) && !isReopenedChatTabId(tabId)) {
      activateTerminalTabOnOwner(
        worktreeId,
        tabId,
        leafId,
        host?.kind === 'runtime' ? host.environmentId : undefined,
        undefined,
        expiresAt
      )
    }
    return { requestId, revealed: await waitForDesktopTarget(target, expiresAt) }
  } catch (error) {
    console.error('Failed to reveal terminal pane:', error)
    return { requestId, revealed: false }
  }
}

export function registerTerminalPaneRevealIpcBridge(unsubs: (() => void)[]): void {
  unsubs.push(
    cancelDesktopReveal,
    window.api.ui.onRevealTerminalPane((request) => {
      void revealDesktopTarget(request).then((reply) =>
        window.api.ui.replyTerminalPaneReveal(reply)
      )
    })
  )
}
