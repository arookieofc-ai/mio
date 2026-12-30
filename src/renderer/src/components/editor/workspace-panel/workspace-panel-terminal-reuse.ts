import type { AppState } from '@/store/types'
import { resolvePrimaryLayoutPtyId } from '@/store/terminals/pty/terminal-pty-identities'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  isTerminalLeafId,
  makePaneKey
} from '../../../../../shared/workspace-layout/stable-pane-id'
import type { WorkspacePanelRequest } from './workspace-panel-state'

export type ReusableWorkspacePanelTerminal = {
  ptyId: string
  paneKey: string
  sourceTabId: string
  shellOverride?: string
}

function terminalTabMatchesHost(
  state: Pick<AppState, 'unifiedTabsByWorktree'>,
  worktreeId: string,
  tabId: string,
  hostId: string
): boolean {
  const entries = (state.unifiedTabsByWorktree[worktreeId] ?? []).filter(
    (tab) => tab.contentType === 'terminal' && tab.entityId === tabId
  )
  if (entries.length === 0) {
    return true
  }
  const isLocalHost = parseExecutionHostId(hostId)?.kind === 'local'
  return entries.some(
    (entry) => entry.executionHostId === hostId || (!entry.executionHostId && isLocalHost)
  )
}

export function resolveWorkspacePanelTerminalReuse(
  state: Pick<
    AppState,
    | 'activeTabId'
    | 'activeTabIdByWorktree'
    | 'activeTabType'
    | 'activeWorktreeId'
    | 'ptyIdsByTabId'
    | 'tabsByWorktree'
    | 'terminalLayoutsByTabId'
    | 'unifiedTabsByWorktree'
  >,
  request: Pick<WorkspacePanelRequest, 'worktreeId' | 'hostId'>
): ReusableWorkspacePanelTerminal | null {
  const tabs = (state.tabsByWorktree[request.worktreeId] ?? []).filter((tab) =>
    terminalTabMatchesHost(state, request.worktreeId, tab.id, request.hostId)
  )
  const tabsById = new Map(tabs.map((tab) => [tab.id, tab]))
  const rememberedTabId = state.activeTabIdByWorktree[request.worktreeId]
  const globallyActiveTabId =
    state.activeWorktreeId === request.worktreeId && state.activeTabType === 'terminal'
      ? state.activeTabId
      : null
  const orderedTabIds = [
    rememberedTabId,
    globallyActiveTabId,
    ...tabs.map((tab) => tab.id),
    ...(state.unifiedTabsByWorktree[request.worktreeId] ?? [])
      .filter((tab) => tab.contentType === 'terminal')
      .map((tab) => tab.entityId)
  ].filter((tabId, index, all): tabId is string => Boolean(tabId) && all.indexOf(tabId) === index)

  for (const tabId of orderedTabIds) {
    const tab = tabsById.get(tabId)
    if (!tab) {
      continue
    }
    const livePtyIds = state.ptyIdsByTabId[tab.id] ?? (tab.ptyId ? [tab.ptyId] : [])
    if (livePtyIds.length === 0) {
      continue
    }
    const layout = state.terminalLayoutsByTabId[tab.id]
    const preferredPtyIds = [
      layout ? resolvePrimaryLayoutPtyId(layout) : null,
      tab.ptyId,
      ...livePtyIds
    ]
    const ptyId = preferredPtyIds.find(
      (candidate): candidate is string =>
        typeof candidate === 'string' && livePtyIds.includes(candidate)
    )
    if (!ptyId) {
      continue
    }
    const activeLeafId = layout?.activeLeafId
    const activeLeafPtyId = activeLeafId ? layout?.ptyIdsByLeafId?.[activeLeafId] : undefined
    const matchingLeafId = Object.entries(layout?.ptyIdsByLeafId ?? {}).find(
      ([leafId, leafPtyId]) => leafPtyId === ptyId && isTerminalLeafId(leafId)
    )?.[0]
    const leafId =
      activeLeafPtyId === ptyId && activeLeafId && isTerminalLeafId(activeLeafId)
        ? activeLeafId
        : matchingLeafId
    return {
      ptyId,
      paneKey: leafId ? makePaneKey(tab.id, leafId) : '',
      sourceTabId: tab.id,
      ...(tab.shellOverride ? { shellOverride: tab.shellOverride } : {})
    }
  }
  return null
}
