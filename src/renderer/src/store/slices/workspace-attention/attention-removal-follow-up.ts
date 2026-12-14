import {
  isTerminalLeafId,
  makePaneKey
} from '../../../../../shared/workspace-layout/stable-pane-id'
import { collectLeafIds } from '../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import type { AppState } from '../../types'
import type { WorkspaceAttentionGet, WorkspaceAttentionSet } from './workspace-attention-contract'
import { settleWorkspaceUnreadFlag } from './workspace-unread-flag'
import { markerTabAddressId, paneKeyTabId, workspaceMarkerTabs } from './workspace-live-markers'
import {
  CHAT_PANE_ADDRESS_PREFIX,
  chatPaneKey,
  chatPaneKeySessionId
} from '../../../../../shared/agent-session/view/structured-agent-session-projection'

/** The state a marker removal is diffed against; any earlier `get()` satisfies it. */
export type AttentionRemovalSnapshot = Pick<
  AppState,
  | 'unreadTerminalTabs'
  | 'unreadTerminalPanes'
  | 'unreadAgentCompletionPanes'
  | 'tabsByWorktree'
  | 'unifiedTabsByWorktree'
  | 'terminalLayoutsByTabId'
>

type MarkerKey = 'unreadTerminalTabs' | 'unreadTerminalPanes' | 'unreadAgentCompletionPanes'

export type RemovedAttention = {
  /** Workspaces that owned a removed marker, resolved in the snapshot (a closed tab is gone after). */
  workspaceIds: Set<string>
  /** Pane keys whose OS notifications the removal reads. */
  paneKeys: Set<string>
}

export function sameMarkers(
  before: Pick<AppState, MarkerKey>,
  after: Pick<AppState, MarkerKey>
): boolean {
  return (
    before.unreadTerminalTabs === after.unreadTerminalTabs &&
    before.unreadTerminalPanes === after.unreadTerminalPanes &&
    before.unreadAgentCompletionPanes === after.unreadAgentCompletionPanes
  )
}

type TabOwner = { workspaceId: string; sessionId: string | null }

function tabOwnerLookup(state: AttentionRemovalSnapshot, batch: boolean) {
  const workspaceIds = new Set([
    ...Object.keys(state.tabsByWorktree),
    ...Object.keys(state.unifiedTabsByWorktree)
  ])
  const indexes = new Map<
    boolean,
    { byId: Map<string, TabOwner>; bySession: Map<string, TabOwner> }
  >()
  return (tabId: string, paneKey?: string): TabOwner | undefined => {
    const sessionId = paneKey === undefined ? null : chatPaneKeySessionId(paneKey)
    const isChatAddress = tabId.startsWith(CHAT_PANE_ADDRESS_PREFIX)
    let index = indexes.get(isChatAddress)
    if (!index) {
      index = { byId: new Map(), bySession: new Map() }
      for (const workspaceId of workspaceIds) {
        for (const tab of workspaceMarkerTabs(state, workspaceId, isChatAddress)) {
          if (!batch) {
            if (
              sessionId === null
                ? tab.id === tabId || (isChatAddress && markerTabAddressId(tab) === tabId)
                : tab.sessionId === sessionId
            ) {
              return { workspaceId, sessionId: tab.sessionId }
            }
            continue
          }
          const owner = { workspaceId, sessionId: tab.sessionId }
          if (!index.byId.has(tab.id)) {
            index.byId.set(tab.id, owner)
          }
          if (isChatAddress && tab.sessionId !== null && !index.bySession.has(tab.sessionId)) {
            index.bySession.set(tab.sessionId, owner)
            const address = markerTabAddressId(tab)
            if (!index.byId.has(address)) {
              index.byId.set(address, owner)
            }
          }
        }
      }
      indexes.set(isChatAddress, index)
    }
    return sessionId === null ? index.byId.get(tabId) : index.bySession.get(sessionId)
  }
}

function removedKeys(
  before: AttentionRemovalSnapshot,
  after: AttentionRemovalSnapshot,
  record: MarkerKey
): string[] {
  const next = after[record]
  return before[record] === next ? [] : Object.keys(before[record]).filter((key) => !next[key])
}

/** Markers present in `before` and gone in `after`; null when no marker record changed. */
export function collectRemovedAttention(
  before: AttentionRemovalSnapshot,
  after: AttentionRemovalSnapshot
): RemovedAttention | null {
  if (sameMarkers(before, after)) {
    return null
  }
  const removed: RemovedAttention = { workspaceIds: new Set(), paneKeys: new Set() }
  const removedTerminalTabs = removedKeys(before, after, 'unreadTerminalTabs')
  const removedPaneKeys = [
    ...removedKeys(before, after, 'unreadTerminalPanes'),
    ...removedKeys(before, after, 'unreadAgentCompletionPanes')
  ]
  const batchSize = removedTerminalTabs.length + removedPaneKeys.length
  if (batchSize === 0) {
    return null
  }
  const findOwner = tabOwnerLookup(before, batchSize > 1)
  for (const tabId of removedTerminalTabs) {
    const owner = findOwner(tabId)
    if (!owner) {
      continue
    }
    removed.workspaceIds.add(owner.workspaceId)
    // Why every leaf: a tab-level bell has no pane marker naming the pane that rang.
    if (owner.sessionId !== null) {
      removed.paneKeys.add(chatPaneKey(owner.sessionId))
    }
    for (const leafId of collectLeafIds(before.terminalLayoutsByTabId[tabId]?.root)) {
      if (isTerminalLeafId(leafId)) {
        removed.paneKeys.add(makePaneKey(tabId, leafId))
      }
    }
  }
  for (const paneKey of removedPaneKeys) {
    removed.paneKeys.add(paneKey)
    const tabId = paneKeyTabId(paneKey)
    const owner = tabId === null ? null : findOwner(tabId, paneKey)
    if (owner) {
      removed.workspaceIds.add(owner.workspaceId)
    }
  }
  return removed.paneKeys.size > 0 || removed.workspaceIds.size > 0 ? removed : null
}

/** One dismiss per operation; main retires each pane's Notification Center thread and announced ids. */
export function dismissReadNotifications(paneKeys: ReadonlySet<string>): void {
  if (paneKeys.size === 0 || typeof window === 'undefined') {
    return
  }
  void window.api?.notifications?.dismiss?.([], [...paneKeys])?.catch(() => {})
}

/** After marker-removing updates, settle affected workspace flags and dismiss pane notifications; no marker removal leaves manual unread intact. */
export function settleAttentionRemovedBy(
  set: WorkspaceAttentionSet,
  get: WorkspaceAttentionGet,
  remove: () => void,
  options?: {
    settleFlags?: boolean
    /** Where the tabs were before a removal main's frame already made. */
    tabsBefore?: Pick<
      AttentionRemovalSnapshot,
      'tabsByWorktree' | 'unifiedTabsByWorktree' | 'terminalLayoutsByTabId'
    >
  }
): void {
  const before = { ...get(), ...options?.tabsBefore }
  remove()
  const removed = collectRemovedAttention(before, get())
  if (!removed) {
    return
  }
  if (options?.settleFlags !== false) {
    for (const workspaceId of removed.workspaceIds) {
      settleWorkspaceUnreadFlag(set, get, workspaceId, 'markers')
    }
  }
  dismissReadNotifications(removed.paneKeys)
}
