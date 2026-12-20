import { randomUUID } from 'node:crypto'
import { BrowserError } from '../../../browser/browser-error'
import type { RuntimeBrowserCommandHost } from '../../../runtime/browser/commands/browser-command-contracts'
import type { ElectronSidecarTabRegistry } from './electron-sidecar-tab-registry'
import * as SidecarResults from './electron-sidecar-result-schemas'
import {
  publishSidecarCreatedTab,
  SIDECAR_CREATE_STRIPPED_KEYS
} from './electron-sidecar-session-tabs'

/** Readies a create for the sidecar; a page it already runs answers at once instead. */
export function prepareSidecarCreateParams(
  params: Record<string, unknown>,
  tabs: ElectronSidecarTabRegistry,
  requestedPageId: string | undefined,
  worktreeId: string | undefined
): { browserPageId: string } | null {
  if (requestedPageId) {
    if (tabs.find(requestedPageId)) {
      tabs.require(requestedPageId, worktreeId)
      return { browserPageId: requestedPageId }
    }
    // Sidecars mint their own IDs; the registry maps the caller's ID to the sidecar's.
    delete params.page
  }
  // The sidecar opens an offscreen server page; main's layout, not the sidecar, places its tab.
  params.placement = { kind: 'server' }
  SIDECAR_CREATE_STRIPPED_KEYS.forEach((key) => delete params[key])
  return null
}

type SidecarCreate = {
  host: RuntimeBrowserCommandHost
  tabs: ElectronSidecarTabRegistry
  worktreeId: string | undefined
  requestedPageId: string | undefined
  original: Record<string, unknown>
  rawCaller: unknown
  send: () => Promise<unknown>
  close: (sidecarPageId: string) => Promise<unknown>
}

export class ElectronSidecarTabOpens {
  private readonly pending = new Map<string, Promise<unknown>>()

  async create(input: SidecarCreate): Promise<unknown> {
    const id = input.requestedPageId
    if (!id) {
      return createElectronSidecarTab(input)
    }
    const opening = this.pending.get(id)
    if (opening) {
      await opening
      input.tabs.require(id, input.worktreeId)
      return { browserPageId: id }
    }
    const created = createElectronSidecarTab(input)
    this.pending.set(id, created)
    try {
      return await created
    } finally {
      this.pending.delete(id)
    }
  }
}

async function createElectronSidecarTab(input: SidecarCreate): Promise<unknown> {
  const { host, tabs, worktreeId, original } = input
  const saved = host.serveBrowserTabs
  const layout =
    worktreeId && saved?.canWriteLayout(worktreeId)
      ? { worktreeId, browserPageId: input.requestedPageId ?? randomUUID() }
      : undefined
  const initial = {
    url: typeof original.url === 'string' && original.url ? original.url : 'about:blank',
    ...(typeof original.profileId === 'string' && original.profileId !== 'default'
      ? { profileId: original.profileId }
      : {})
  }
  const newTab = layout && saved && !saved.isSaved(layout)
  if (newTab) {
    await saved.opened({
      worktreeId: layout.worktreeId,
      pageId: layout.browserPageId,
      ...initial,
      title: '',
      ...(typeof original.targetGroupId === 'string' ? { groupId: original.targetGroupId } : {})
    })
    if (!saved.isSaved(layout)) {
      throw new BrowserError('browser_error', 'Could not save the browser tab.')
    }
  }
  let created: ReturnType<typeof SidecarResults.BrowserPageResult.parse>
  try {
    created = SidecarResults.BrowserPageResult.parse(await input.send())
  } catch (error) {
    if (newTab) {
      host.retireRuntimeOwnedBrowserSessionTab?.(layout.worktreeId, layout.browserPageId)
    }
    throw error
  }
  if (layout && !saved?.isSaved(layout)) {
    await input.close(created.browserPageId).catch(() => {})
    throw new BrowserError('browser_tab_closed', 'The browser tab closed while opening.')
  }
  const page = tabs.register(
    created.browserPageId,
    layout?.browserPageId ?? input.requestedPageId,
    worktreeId,
    initial
  )
  if (worktreeId) {
    await publishSidecarCreatedTab(host, worktreeId, page.publicPageId, original, input.rawCaller)
  }
  return { ...created, browserPageId: page.publicPageId }
}

/** A saved tab whose sidecar page is gone (the sidecar restarted) closes by its saved tab, or no one could close it. */
export function closeSavedTabWithoutSidecarPage(
  host: RuntimeBrowserCommandHost,
  tabs: ElectronSidecarTabRegistry,
  worktreeId: string | undefined,
  pageId: string
): { closed: true } | null {
  if (tabs.find(pageId)) {
    return null
  }
  const owner = worktreeId ?? host.serveBrowserTabs?.savedWorktreeOf(pageId)
  return owner !== undefined && host.retireRuntimeOwnedBrowserSessionTab?.(owner, pageId) === true
    ? { closed: true }
    : null
}
