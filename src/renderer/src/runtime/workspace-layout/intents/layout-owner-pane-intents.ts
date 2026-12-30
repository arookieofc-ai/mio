import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'

/** Intents outlive their frame only when a tab never mounts again; keep the newest few. */
const MAX_INTENTS = 64

/** 'user': the user's close, with its status and launch clean-up. 'exit': its terminal ended. */
export type PaneCloseKind = 'user' | 'exit'

const closing = new Map<string, { tabId: string; kind: PaneCloseKind }>()

function remember<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key)
  map.set(key, value)
  if (map.size > MAX_INTENTS) {
    map.delete(map.keys().next().value!)
  }
}

export function expectPaneToClose(tabId: string, leafId: string, kind: PaneCloseKind): () => void {
  const intent = { tabId, kind }
  remember(closing, leafId, intent)
  return () => {
    if (closing.get(leafId) === intent) {
      closing.delete(leafId)
    }
  }
}

const focused = new Map<string, { tabId: string }>()

/** The user's own split in this window, whose new pane takes keyboard focus when drawn. */
export function expectPaneToMountFocused(tabId: string, leafId: string): () => void {
  const intent = { tabId }
  remember(focused, leafId, intent)
  return () => {
    if (focused.get(leafId) === intent) {
      focused.delete(leafId)
    }
  }
}

export function takePaneMountFocused(tabId: string, leafId: string): boolean {
  if (focused.get(leafId)?.tabId !== tabId) {
    return false
  }
  focused.delete(leafId)
  return true
}

/** A cold tab can mount with the new pane already in the tree, bypassing insertion. */
export function takeRestoredPaneFocus(
  tabId: string,
  panes: ReadonlyMap<string, number>
): number | undefined {
  let requested: number | undefined
  for (const [leafId, intent] of focused) {
    if (intent.tabId === tabId && panes.has(leafId)) {
      focused.delete(leafId)
      requested = panes.get(leafId)
    }
  }
  return requested
}

/** Of these panes, how many no close of this window's is about to take. */
export function panesLeftAfterPendingCloses(tabId: string, leafIds: readonly string[]): number {
  return leafIds.filter((leafId) => closing.get(leafId)?.tabId !== tabId).length
}

export function takePaneCloseIntent(tabId: string, leafId: string): PaneCloseKind | null {
  const intent = closing.get(leafId)
  if (intent?.tabId !== tabId) {
    return null
  }
  closing.delete(leafId)
  return intent.kind
}

/** Row fields only this window knows, for a tab main's frame will create. */
export type TabRowFields = Pick<TerminalTab, 'pendingActivationSpawn'>

const rowFields = new Map<string, TabRowFields>()

export function expectTabRowFields(tabId: string, fields: TabRowFields): () => void {
  remember(rowFields, tabId, fields)
  return () => {
    if (rowFields.get(tabId) === fields) {
      rowFields.delete(tabId)
    }
  }
}

export function takeTabRowFields(tabId: string): TabRowFields | null {
  const fields = rowFields.get(tabId) ?? null
  rowFields.delete(tabId)
  return fields
}

/**
 * A tab the user moved out of `fromGroupId`, selected in the frame flush that shows it moved (L120).
 * `selection` is the workspace's selection the move left (null until known); any other selection
 * by then means the user chose since, and the intent is dropped.
 */
export type MovedTabSelection = {
  worktreeId: string
  tabId: string
  fromGroupId: string
  selection: string | null
}

const movedTabSelections = new Map<string, MovedTabSelection>()

/** A newer move in the workspace replaces any older one's; the returned call drops this one. */
export function expectMovedTabSelection(intent: MovedTabSelection): () => void {
  for (const [tabId, other] of movedTabSelections) {
    if (other.worktreeId === intent.worktreeId) {
      movedTabSelections.delete(tabId)
    }
  }
  remember(movedTabSelections, intent.tabId, intent)
  return () => {
    if (movedTabSelections.get(intent.tabId) === intent) {
      movedTabSelections.delete(intent.tabId)
    }
  }
}

export function pendingMovedTabSelections(): readonly MovedTabSelection[] {
  return [...movedTabSelections.values()]
}

export function dropMovedTabSelection(intent: MovedTabSelection): void {
  if (movedTabSelections.get(intent.tabId) === intent) {
    movedTabSelections.delete(intent.tabId)
  }
}
