import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'

export function forgetStoppedPaneTerminal(
  snapshot: RuntimeMobileSessionTabsSnapshot | undefined,
  tabId: string,
  leafId: string,
  ptyId: string
): RuntimeMobileSessionTabsSnapshot | undefined {
  let changed = false
  const tabs = snapshot?.tabs.map((tab) => {
    if (tab.type !== 'terminal' || tab.parentTabId !== tabId) {
      return tab
    }
    const own = tab.leafId === leafId && tab.ptyId === ptyId
    const layout = tab.parentLayout
    const inLayout = layout?.ptyIdsByLeafId?.[leafId] === ptyId
    if (!own && !inLayout) {
      return tab
    }
    changed = true
    const { [leafId]: _stopped, ...ptyIdsByLeafId } = layout?.ptyIdsByLeafId ?? {}
    return {
      ...tab,
      ...(own ? { ptyId: null, incarnationId: null } : {}),
      ...(layout && inLayout ? { parentLayout: { ...layout, ptyIdsByLeafId } } : {})
    }
  })
  return snapshot && tabs && changed ? { ...snapshot, tabs } : undefined
}
