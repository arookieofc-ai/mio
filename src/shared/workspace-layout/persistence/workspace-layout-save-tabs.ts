// Derive legacy terminal rows, tab-bar entries and all order fields from the canonical layout order.

import type { ExecutionHostId } from '../../execution-host/execution-host'
import type { Tab } from '../tab-groups/tab-types'
import type { TerminalLayoutSnapshot, TerminalTab } from '../terminal-tab-types'
import { pickStoredFields, setStoredField } from './stored-record-fields'
import { collectLayoutLeafIdsInOrder } from '../terminal-topology/terminal-pane-tree'
import type { DesktopLayoutView, LayoutContentFacts } from './workspace-layout-beside'
import type {
  LayoutLeaf,
  LayoutTab,
  LayoutTerminalTab,
  WorkspaceLayout
} from '../workspace-layout-model'
import { tabExecutionHostId } from '../editor-tabs/workspace-layout-tab-host'
import {
  TAB_BAR_ONLY_FIELDS,
  TAB_DISPLAY_FIELDS,
  TERMINAL_STARTUP_FIELDS
} from '../tab-groups/layout-tab-field-keys'

export type WorkspaceSaveScope = {
  workspaceKey: string
  worktreeId: string
  hostId: ExecutionHostId
  workspace: Pick<WorkspaceLayout, 'worktreeId' | 'tabs' | 'editorFiles'>
  leaves: Readonly<Record<string, LayoutLeaf>>
  facts: LayoutContentFacts
  view: DesktopLayoutView
}

/** The row's terminal: the focused pane's, else the first bound pane's, else none. */
function rowPtyId(
  tab: LayoutTerminalTab,
  scope: WorkspaceSaveScope,
  leafIds: readonly string[]
): string | null {
  const focused = scope.view.panes[tab.entityId]?.activeLeafId
  if (focused && leafIds.includes(focused)) {
    const ptyId = scope.leaves[focused]?.ptyId
    if (ptyId !== undefined) {
      return ptyId
    }
  }
  for (const leafId of leafIds) {
    const ptyId = scope.leaves[leafId]?.ptyId
    if (ptyId !== undefined) {
      return ptyId
    }
  }
  return null
}

/** The one live title, written as both the row title and the tab-bar label. */
function terminalTitle(tab: LayoutTerminalTab, facts: LayoutContentFacts): string {
  return (
    facts.terminalRows[tab.entityId]?.title ?? tab.customTitle ?? tab.terminal.defaultTitle ?? ''
  )
}

export function saveTerminalRow(
  tab: LayoutTerminalTab,
  sortOrder: number,
  scope: WorkspaceSaveScope,
  leafIds = collectLayoutLeafIdsInOrder(tab.panes.root)
): TerminalTab {
  const row = scope.facts.terminalRows[tab.entityId]
  return {
    id: tab.entityId,
    ptyId: rowPtyId(tab, scope, leafIds),
    title: terminalTitle(tab, scope.facts),
    ...pickStoredFields(tab.terminal, ['defaultTitle']),
    worktreeId: scope.worktreeId,
    ...(tab.generatedTitle !== undefined ? { generatedTitle: tab.generatedTitle } : {}),
    ...pickStoredFields(tab, TAB_DISPLAY_FIELDS),
    customTitle: tab.customTitle,
    color: tab.color,
    sortOrder,
    createdAt: tab.createdAt,
    ...pickStoredFields(row ?? {}, ['generation']),
    ...pickStoredFields(tab.terminal, TERMINAL_STARTUP_FIELDS)
  }
}

export function saveTabBarEntry(
  tab: LayoutTab,
  placement: { groupId: string; sortOrder: number },
  scope: WorkspaceSaveScope
): Tab {
  const { workspaceKey, facts } = scope
  const label =
    tab.kind === 'terminal'
      ? terminalTitle(tab, facts)
      : (facts.tabLabels[workspaceKey]?.[tab.id] ?? '')
  const lastFocusedAt = scope.view.lastFocusedAt[workspaceKey]?.[tab.id]
  return {
    id: tab.id,
    entityId: tab.entityId,
    groupId: placement.groupId,
    worktreeId: scope.worktreeId,
    executionHostId: tabExecutionHostId(tab, scope.workspace, scope.hostId),
    contentType: tab.kind,
    label,
    ...(tab.generatedTitle !== undefined ? { generatedLabel: tab.generatedTitle } : {}),
    ...pickStoredFields(tab, TAB_DISPLAY_FIELDS),
    customLabel: tab.customTitle,
    color: tab.color,
    sortOrder: placement.sortOrder,
    createdAt: tab.createdAt,
    ...pickStoredFields(tab, TAB_BAR_ONLY_FIELDS),
    ...(lastFocusedAt !== undefined ? { lastFocusedAt } : {})
  }
}

/** A focused or expanded pane that no longer exists falls back as today's writer does. */
export function saveTerminalLayout(
  tab: LayoutTerminalTab,
  scope: Pick<WorkspaceSaveScope, 'leaves' | 'facts' | 'view'>,
  leafIds = collectLayoutLeafIdsInOrder(tab.panes.root)
): TerminalLayoutSnapshot {
  const { panes } = tab
  const { leaves, facts } = scope
  const selection = scope.view.panes[tab.entityId]
  const activeLeafId = selection?.activeLeafId
  const expandedLeafId = selection?.expandedLeafId
  // Persist bindings even when empty. Other maps appear with their first value.
  const ptyIdsByLeafId: Record<string, string> = {}
  let buffersByLeafId: TerminalLayoutSnapshot['buffersByLeafId']
  let scrollbackRefsByLeafId: TerminalLayoutSnapshot['scrollbackRefsByLeafId']
  let titlesByLeafId: TerminalLayoutSnapshot['titlesByLeafId']
  let lastGridsByLeafId: TerminalLayoutSnapshot['lastGridsByLeafId']
  for (const leafId of leafIds) {
    const leaf = leaves[leafId]
    const scrollback = facts.scrollback[leafId]
    if (leaf?.ptyId !== undefined) {
      setStoredField(ptyIdsByLeafId, leafId, leaf.ptyId)
    }
    if (scrollback?.buffer !== undefined) {
      buffersByLeafId ??= {}
      setStoredField(buffersByLeafId, leafId, scrollback.buffer)
    }
    if (scrollback?.scrollbackRef !== undefined) {
      scrollbackRefsByLeafId ??= {}
      setStoredField(scrollbackRefsByLeafId, leafId, scrollback.scrollbackRef)
    }
    if (leaf?.title !== undefined) {
      titlesByLeafId ??= {}
      setStoredField(titlesByLeafId, leafId, leaf.title)
    }
    if (leaf?.lastGrid !== undefined) {
      lastGridsByLeafId ??= {}
      setStoredField(lastGridsByLeafId, leafId, leaf.lastGrid)
    }
  }
  return {
    root: panes.root,
    activeLeafId:
      activeLeafId !== undefined && (activeLeafId === null || leafIds.includes(activeLeafId))
        ? activeLeafId
        : (leafIds[0] ?? null),
    expandedLeafId: expandedLeafId && leafIds.includes(expandedLeafId) ? expandedLeafId : null,
    ...pickStoredFields(panes, ['chatLeafId']),
    ptyIdsByLeafId,
    ...(buffersByLeafId ? { buffersByLeafId } : {}),
    ...(scrollbackRefsByLeafId ? { scrollbackRefsByLeafId } : {}),
    ...(titlesByLeafId ? { titlesByLeafId } : {}),
    ...(lastGridsByLeafId ? { lastGridsByLeafId } : {})
  }
}
