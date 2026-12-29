// Serialize the model and beside records into session documents older builds understand; derive redundant fields from one source.

import type { SleepingAgentSessionRecord } from '../../agent-session/lifecycle/agent-session-resume'
import type { BrowserWorkspace } from '../../browser/workspaces/browser-workspace-types'
import type { ClosedTerminalTabTombstonesByTabId } from '../terminal-surfaces/closed-terminal-tab-tombstones'
import { filterRecentTabIds } from '../tab-groups/tab-order'
import type { Tab, TabGroup, TabGroupLayoutNode } from '../tab-groups/tab-types'
import type { TerminalTab } from '../terminal-tab-types'
import type {
  PersistedOpenFile,
  WorkspaceSessionState
} from '../../workspace-session/workspace-session-state-types'
import { pickStoredFields } from './stored-record-fields'
import { pruneGroupLayout } from '../../workspace-session/workspace-session-terminal-tab-close'
import {
  BLANK_BROWSER_TAB_STATE,
  CARRIED_SESSION_FIELDS,
  FACT_SESSION_FIELDS,
  VIEW_SESSION_FIELDS
} from './workspace-layout-beside'
import {
  editorFileKey,
  editorFileMatchKey,
  editorTabMatchKey
} from '../editor-tabs/workspace-layout-editor-tab-file'
import type { LoadedWorkspaceLayout } from './workspace-layout-load-types'
import { collectLayoutLeafIdsInOrder } from '../terminal-topology/terminal-pane-tree'
import {
  paneKeyOf,
  tabsInOrder,
  type LayoutEditorFile,
  type LayoutTerminalTab,
  type WorkspaceLayout
} from '../workspace-layout-model'
import { saveTabBarEntry, saveTerminalLayout, saveTerminalRow } from './workspace-layout-save-tabs'

type WorkspaceMaps = {
  tabsByWorktree: Record<string, TerminalTab[]>
  terminalLayoutsByTabId: WorkspaceSessionState['terminalLayoutsByTabId']
  unifiedTabs: Record<string, Tab[]>
  tabGroups: Record<string, TabGroup[]>
  tabGroupLayouts: Record<string, TabGroupLayoutNode>
  openFilesByWorktree: Record<string, PersistedOpenFile[]>
  browserTabsByWorktree: Record<string, BrowserWorkspace[]>
}

type TerminalLeafIds = Map<LayoutTerminalTab, readonly string[]>

function saveWorkspace(
  key: string,
  workspace: WorkspaceLayout,
  loaded: LoadedWorkspaceLayout,
  session: WorkspaceMaps,
  terminalLeafIds: TerminalLeafIds
): void {
  const { facts, desktopView: view } = loaded
  const { worktreeId } = workspace
  const scope = {
    workspaceKey: key,
    worktreeId,
    hostId: loaded.layout.hostId,
    workspace,
    leaves: workspace.leaves ?? {},
    facts,
    view
  }
  const tabs = tabsInOrder(workspace)
  const placed = new Set(tabs)
  for (const tab of workspace.tabs) {
    if (!placed.has(tab)) {
      tabs.push(tab)
    }
  }
  const rows: TerminalTab[] = []
  const placement = new Map<string, { groupId: string; index: number }>()
  for (const group of workspace.groups) {
    group.tabOrder.forEach((tabId, index) => placement.set(tabId, { groupId: group.id, index }))
  }
  const entries: Tab[] = []
  for (const tab of tabs) {
    const place = placement.get(tab.id)
    if (tab.kind === 'terminal') {
      const leafIds = collectLayoutLeafIdsInOrder(tab.panes.root)
      terminalLeafIds.set(tab, leafIds)
      rows.push(saveTerminalRow(tab, rows.length, scope, leafIds))
      session.terminalLayoutsByTabId[tab.entityId] = saveTerminalLayout(tab, scope, leafIds)
    }
    if (place) {
      entries.push(saveTabBarEntry(tab, { groupId: place.groupId, sortOrder: place.index }, scope))
    }
  }
  if (rows.length > 0 || loaded.layout.legacy.terminalRowOwners[key]) {
    session.tabsByWorktree[key] = rows
  }
  const groups: TabGroup[] = workspace.groups
    .filter((group) => group.tabOrder.length > 0)
    .map((group) => {
      const selection = view.groups[key]?.[group.id]
      const activeTabId = selection?.activeTabId
      return {
        id: group.id,
        ...(group.isChatPanel ? { isChatPanel: true } : {}),
        worktreeId,
        activeTabId: activeTabId && group.tabOrder.includes(activeTabId) ? activeTabId : null,
        tabOrder: group.tabOrder,
        ...(selection?.recentTabIds
          ? {
              recentTabIds: filterRecentTabIds(selection.recentTabIds, group.tabOrder)
            }
          : {})
      }
    })
  if (groups.length > 0) {
    session.unifiedTabs[key] = entries
    session.tabGroups[key] = groups
    // Persist only nonempty groups and tree nodes naming them, matching existing writers.
    const persistedIds = new Set(groups.map((group) => group.id))
    session.tabGroupLayouts[key] = pruneGroupLayout(workspace.groupLayout, persistedIds) ?? {
      type: 'leaf',
      groupId: groups[0]!.id
    }
  }
  if (workspace.editorFiles) {
    // Tabs own preview state; persist the file’s copy only when at least one tab is preview.
    const previewFiles = new Set<string | LayoutEditorFile>()
    for (const tab of workspace.tabs) {
      if (tab.kind === 'editor' && tab.isPreview) {
        const file = editorTabMatchKey(workspace, tab.entityId)
        if (file !== undefined) {
          previewFiles.add(file)
        }
      }
    }
    session.openFilesByWorktree[key] = workspace.editorFiles.map((file): PersistedOpenFile => ({
      ...file,
      worktreeId,
      ...(previewFiles.has(editorFileMatchKey(file)) ? { isPreview: true } : {}),
      ...view.editorDrafts[key]?.[editorFileKey(file)]
    }))
  }
  if (workspace.browserTabs) {
    session.browserTabsByWorktree[key] = workspace.browserTabs.map((tab): BrowserWorkspace => ({
      ...tab,
      worktreeId,
      ...(facts.browserTabs[key]?.[tab.id] ?? BLANK_BROWSER_TAB_STATE)
    }))
  }
}

/** Records keyed by pane key, each tab and workspace filled from where its pane sits. */
function saveWorkspaceRecords(
  { layout, carried }: LoadedWorkspaceLayout,
  terminalLeafIds: TerminalLeafIds
): Partial<WorkspaceSessionState> {
  const sleeping: Record<string, SleepingAgentSessionRecord> = {
    ...carried.unplacedSleepingRecords
  }
  const incarnations: Record<string, string> = { ...carried.unplacedIncarnations }
  const closed: ClosedTerminalTabTombstonesByTabId = { ...carried.unplacedClosedTabs }
  for (const { worktreeId, tabs, leaves, closedTerminalTabs } of Object.values(layout.workspaces)) {
    for (const tab of tabs) {
      const leafIds = tab.kind === 'terminal' ? (terminalLeafIds.get(tab) ?? []) : []
      for (const leafId of leafIds) {
        const leaf = leaves?.[leafId]
        const paneKey = paneKeyOf(tab.entityId, leafId)
        if (leaf?.incarnationId !== undefined) {
          incarnations[paneKey] = leaf.incarnationId
        }
        const record = leaf?.sleeping ?? leaf?.resume
        if (record) {
          sleeping[paneKey] = { paneKey, tabId: tab.entityId, worktreeId, ...record }
        }
      }
    }
    for (const [tabId, entry] of Object.entries(closedTerminalTabs ?? {})) {
      closed[tabId] = { ...entry, worktreeId }
    }
  }
  return {
    ...(Object.keys(sleeping).length > 0 ? { sleepingAgentSessionsByPaneKey: sleeping } : {}),
    ...(Object.keys(incarnations).length > 0
      ? { terminalPtyIncarnationsByPaneKey: incarnations }
      : {}),
    ...(Object.keys(closed).length > 0 ? { closedTerminalTabTombstonesByTabId: closed } : {})
  }
}

export function saveWorkspaceLayout(loaded: LoadedWorkspaceLayout): WorkspaceSessionState {
  const { layout, desktopView: view, facts, carried } = loaded
  const { records, legacy } = layout
  const maps: WorkspaceMaps = {
    tabsByWorktree: {},
    terminalLayoutsByTabId: { ...carried.unownedTerminalLayouts },
    unifiedTabs: {},
    tabGroups: {},
    tabGroupLayouts: {},
    openFilesByWorktree: {},
    browserTabsByWorktree: {}
  }
  const terminalLeafIds: TerminalLeafIds = new Map()
  for (const [key, workspace] of Object.entries(layout.workspaces)) {
    saveWorkspace(key, workspace, loaded, maps, terminalLeafIds)
  }
  return {
    ...pickStoredFields(view, VIEW_SESSION_FIELDS),
    activeRepoId: view.activeRepoId,
    activeWorktreeId: view.activeWorktreeId,
    activeTabId: view.activeTabId,
    ...pickStoredFields(facts, FACT_SESSION_FIELDS),
    ...pickStoredFields(carried, CARRIED_SESSION_FIELDS),
    ...maps,
    ...saveWorkspaceRecords(loaded, terminalLeafIds),
    ...(records.defaultTabsAppliedByWorkspace
      ? { defaultTerminalTabsAppliedByWorktreeId: records.defaultTabsAppliedByWorkspace }
      : {}),
    ...(records.clientHostedBrowserPagesByWorkspace
      ? { clientHostedBrowserPagesByWorktree: records.clientHostedBrowserPagesByWorkspace }
      : {}),
    ...(records.closedTerminalPanesByPaneKey
      ? { closedTerminalPanesByPaneKey: records.closedTerminalPanesByPaneKey }
      : {}),
    ...(legacy.topologyRevisionByRepoId
      ? { terminalTopologyRevisionByRepoId: legacy.topologyRevisionByRepoId }
      : {})
  }
}
