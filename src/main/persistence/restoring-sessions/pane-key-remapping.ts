import type { PersistedState } from '../../../shared/mio-profiles/persisted-state-types'
import { isTerminalLeafId, makePaneKey } from '../../../shared/workspace-layout/stable-pane-id'

type PaneKeyRemaps = ReadonlyMap<string, string>

export function indexLegacyPaneKeyRemaps(
  leafIdsByTab: ReadonlyMap<string, ReadonlyMap<string, string>>
): PaneKeyRemaps {
  const remaps = new Map<string, string>()
  for (const [tabId, leaves] of leafIdsByTab) {
    if (!tabId || tabId.includes(':')) {
      continue
    }
    for (const [leafId, target] of leaves) {
      if (leafId && leafId !== target && !isTerminalLeafId(leafId) && isTerminalLeafId(target)) {
        remaps.set(`${tabId}:${leafId}`, makePaneKey(tabId, target))
      }
    }
  }
  return remaps
}

function remapPaneKeys(
  values: Record<string, number> | undefined,
  remaps: PaneKeyRemaps
): Record<string, number> | undefined {
  if (!values || remaps.size === 0) {
    return undefined
  }
  // Probe live legacy aliases, not the accumulated history in each record.
  for (const paneKey of remaps.keys()) {
    if (Object.prototype.propertyIsEnumerable.call(values, paneKey)) {
      return rebuildPaneKeys(values, remaps)
    }
  }
  return undefined
}

function rebuildPaneKeys(
  values: Record<string, number>,
  remaps: PaneKeyRemaps
): Record<string, number> {
  const next: Record<string, number> = {}
  for (const paneKey of Object.keys(values)) {
    const value = values[paneKey]
    const target = remaps.get(paneKey) ?? paneKey
    const existing = next[target]
    next[target] = existing === undefined ? value : Math.max(existing, value)
  }
  return next
}

const PANE_KEY_MAP_FIELDS = [
  'acknowledgedAgentsByPaneKey',
  'activityClearedAtByPaneKey',
  'manuallyUnreadTurnsByPaneKey'
] as const

type UiState = PersistedState['ui']
type PaneKeyMapPatch = Pick<UiState, (typeof PANE_KEY_MAP_FIELDS)[number]>

export function remapWorkspacePaneUi(
  ui: PaneKeyMapPatch | undefined,
  remaps: PaneKeyRemaps
): PaneKeyMapPatch | undefined {
  let patch: PaneKeyMapPatch | undefined
  for (const key of PANE_KEY_MAP_FIELDS) {
    const values = remapPaneKeys(ui?.[key], remaps)
    if (values !== undefined) {
      ;(patch ??= {})[key] = values
    }
  }
  return patch
}
