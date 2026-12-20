import type { RuntimeMobileSessionBrowserTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import type { BrowserTabInfo } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import { runtimeBrowserEngineSessionTabs } from '../../browser/installation/runtime-browser-commands-factory'

const EMPTY_PERSISTED_TAB_PROPS: ReadonlyMap<string, Pick<Tab, 'color' | 'isPinned'>> = new Map()

/** Out-of-process engine pages, listed like bridge pages so client projection keeps their rows. */
export function listEngineBrowserTabs(worktreeId: string): Omit<BrowserTabInfo, 'index'>[] {
  return runtimeBrowserEngineSessionTabs(worktreeId).flatMap((tab) =>
    tab.browserPageId
      ? [
          {
            browserPageId: tab.browserPageId,
            url: tab.url,
            ...(typeof tab.httpStatus === 'number' && tab.httpStatus > 0
              ? { httpStatus: tab.httpStatus }
              : {}),
            title: tab.title,
            active: tab.isActive,
            worktreeId,
            profileId: tab.browserProfileId ?? null
          }
        ]
      : []
  )
}

export function projectHeadlessEngineBrowserTabs(
  tabs: readonly RuntimeMobileSessionBrowserTab[],
  rendererPageIds: ReadonlySet<string>,
  readSession: () => WorkspaceSessionState | null | undefined,
  worktreeId: string
): RuntimeMobileSessionBrowserTab[] {
  const filtered = tabs.filter(
    (tab) => !tab.browserPageId || !rendererPageIds.has(tab.browserPageId)
  )
  if (filtered.length === 0) {
    return []
  }
  const propsById = indexPersistedBrowserTabProps(
    readSession(),
    worktreeId,
    filtered.flatMap((tab) => (tab.browserPageId ? [{ browserPageId: tab.browserPageId }] : []))
  )
  return filtered.map((tab) => {
    const persisted = tab.browserPageId ? propsById.get(tab.browserPageId) : null
    return persisted ? { ...tab, ...persisted, isPinned: persisted.isPinned === true } : tab
  })
}

/** Index persisted browser tab color/pin props once per projection so listing N headless tabs stays O(N). */
export function indexPersistedBrowserTabProps(
  session: WorkspaceSessionState | null | undefined,
  worktreeId: string,
  tabs: readonly { browserPageId: string }[]
): ReadonlyMap<string, Pick<Tab, 'color' | 'isPinned'>> {
  if (tabs.length === 0 || !session) {
    return EMPTY_PERSISTED_TAB_PROPS
  }
  const unifiedTabs = session.unifiedTabs?.[worktreeId]
  if (!unifiedTabs || unifiedTabs.length === 0) {
    return EMPTY_PERSISTED_TAB_PROPS
  }
  const result = new Map<string, Pick<Tab, 'color' | 'isPinned'>>()
  const propsById = new Map<string, Pick<Tab, 'color' | 'isPinned'>>()
  const propsByBrowserTabId = new Map<string, Pick<Tab, 'color' | 'isPinned'>>()
  for (const candidate of unifiedTabs) {
    const props = { color: candidate.color, isPinned: candidate.isPinned }
    if (!propsById.has(candidate.id)) {
      propsById.set(candidate.id, props)
    }
    if (!propsById.has(candidate.entityId)) {
      propsById.set(candidate.entityId, props)
    }
    if (candidate.contentType === 'browser' && !propsByBrowserTabId.has(candidate.entityId)) {
      propsByBrowserTabId.set(candidate.entityId, props)
    }
  }
  for (const savedTab of session.browserTabsByWorktree?.[worktreeId] ?? []) {
    const props = propsByBrowserTabId.get(savedTab.id) ?? propsById.get(savedTab.id)
    if (!props) {
      continue
    }
    for (const page of session.browserPagesByWorkspace?.[savedTab.id] ?? []) {
      if (!result.has(page.id)) {
        result.set(page.id, props)
      }
    }
  }
  for (const { browserPageId: pageId } of tabs) {
    if (!result.has(pageId)) {
      const direct = propsById.get(pageId)
      if (direct) {
        result.set(pageId, direct)
      }
    }
  }
  return result
}
