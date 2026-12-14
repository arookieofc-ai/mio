// Read-only runtime layout copy (design 3.3); the owner switch derives store slices from it.

import type { AppState } from '../types'
import { recordDraft } from '../record-transitions/keyed-record-transitions'
import { stableJson } from '../../../../shared/workspace-layout/persistence/workspace-layout-load-report'
import type { PublishedWorkspaceLayout } from '../../../../shared/workspace-layout/published-layout/workspace-layout-published'
import { applyWorkspaceLayoutRecordChange } from '../../../../shared/workspace-layout/published-layout/workspace-layout-records'
import type { WorkspaceLayoutChangeFrame } from '../../../../shared/workspace-layout/published-layout/workspace-layout-stream-frames'

export type WorkspaceLayoutCache = Readonly<Record<string, PublishedWorkspaceLayout>>

export const EMPTY_WORKSPACE_LAYOUT_CACHE: WorkspaceLayoutCache = {}

/** Only writer (design 3.3 applyFromRuntime); keep identity when unchanged. Invalid records throw so callers refetch the stream. */
export function applyLayoutFrame(
  cache: WorkspaceLayoutCache,
  frame: WorkspaceLayoutChangeFrame
): WorkspaceLayoutCache {
  switch (frame.type) {
    case 'workspace':
      // The runtime publishes a workspace only when it changed.
      return { ...cache, [frame.key]: frame.layout }
    case 'removed': {
      if (!(frame.key in cache)) {
        return cache
      }
      const { [frame.key]: _removed, ...rest } = cache
      return rest
    }
    case 'records': {
      const next: Record<string, PublishedWorkspaceLayout> = { ...cache }
      for (const change of frame.workspaces) {
        const layout = applyWorkspaceLayoutRecordChange(next[change.key], change)
        if (layout) {
          next[change.key] = layout
        } else {
          delete next[change.key]
        }
      }
      return frame.workspaces.length > 0 ? next : cache
    }
    case 'snapshot': {
      // Keeps each equal entry, so a reconnect with unchanged data re-renders nothing.
      const next: Record<string, PublishedWorkspaceLayout> = {}
      let changed = false
      for (const { key, layout } of frame.workspaces) {
        const cached = cache[key]
        const keep = cached !== undefined && stableJson(cached) === stableJson(layout)
        next[key] = keep ? cached : layout
        changed ||= !keep
      }
      return changed || Object.keys(next).length !== Object.keys(cache).length ? next : cache
    }
  }
}

type FramePtyBindingState = Pick<
  AppState,
  'tabsByWorktree' | 'ptyIdsByTabId' | 'terminalLayoutsByTabId'
>

/**
 * Drop framed sleeping panes from live activity. Their bindings stay in rows and layouts as wake
 * hints; a frame build clears layout bindings, so the pre-frame layouts name the slept terminals.
 */
export function frameSleptPtyBindingsPatch(
  state: FramePtyBindingState,
  cache: WorkspaceLayoutCache,
  keys: Iterable<string>,
  isHeld: (key: string, tabId: string) => boolean = () => false,
  previousLayouts: FramePtyBindingState['terminalLayoutsByTabId'] = state.terminalLayoutsByTabId
): Partial<Pick<FramePtyBindingState, 'ptyIdsByTabId'>> {
  const ptyIdsByTabId = recordDraft(state.ptyIdsByTabId)
  for (const key of keys) {
    const layout = cache[key]
    const rows = state.tabsByWorktree[key]
    if (!layout || !rows) {
      continue
    }
    const rowIds = new Set(rows.map((row) => row.id))
    for (const tab of layout.tabs) {
      if (
        !tab.terminal ||
        !rowIds.has(tab.entityId) ||
        isHeld(key, tab.id) ||
        (tab.id !== tab.entityId && isHeld(key, tab.entityId))
      ) {
        continue
      }
      const panes = tab.terminal.panes
      const sleeping = panes.filter((pane) => pane.status === 'sleeping')
      const current = state.ptyIdsByTabId[tab.entityId]
      if (sleeping.length === 0 || !current?.length) {
        continue
      }
      if (sleeping.length === panes.length) {
        ptyIdsByTabId.set(tab.entityId, [])
        continue
      }
      const sleptIds = new Set<string>()
      for (const pane of sleeping) {
        for (const ptyId of [
          pane.ptyId,
          state.terminalLayoutsByTabId[tab.entityId]?.ptyIdsByLeafId?.[pane.leafId],
          previousLayouts[tab.entityId]?.ptyIdsByLeafId?.[pane.leafId]
        ]) {
          if (ptyId) {
            sleptIds.add(ptyId)
          }
        }
      }
      const next = current.filter((ptyId) => !sleptIds.has(ptyId))
      if (next.length < current.length) {
        ptyIdsByTabId.set(tab.entityId, next)
      }
    }
  }
  const next = ptyIdsByTabId.finish()
  return next === state.ptyIdsByTabId ? {} : { ptyIdsByTabId: next }
}
