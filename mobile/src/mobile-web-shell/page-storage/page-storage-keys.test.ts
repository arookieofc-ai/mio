import { describe, expect, it } from 'vitest'
import {
  isPageStorageKey,
  isPageStorageKeyForRoute,
  pageRouteWorkspace,
  pageStorageEntriesForInit,
  PAGE_STORAGE_MAX_VALUE_CHARS
} from './page-storage-keys'

const HOST_ROUTE = '/h/host-1'
const SESSION_ROUTE = '/h/host-1/session/wt-1'

describe('the keys a page may read and write', () => {
  it('refuses the rest of the namespace', () => {
    // A broad mio: prefix would let pages rewrite native pairings and push registrations.
    for (const key of [
      'mio:remotePushHostRegistrations',
      'mio:pushServiceNotificationsEnabled',
      'mio:home-snapshot:v1',
      'mio:hosts'
    ]) {
      expect(isPageStorageKey(key), key).toBe(false)
    }
  })

  it('refuses a key that only starts like an allowlisted one', () => {
    expect(isPageStorageKey('mio:last-visited-worktree:other')).toBe(false)
    expect(isPageStorageKey('not-mio:pins:host-1')).toBe(false)
  })
})

describe('the workspace a route names', () => {
  it('reads the session route, decoded as the router decodes it', () => {
    expect(pageRouteWorkspace('/h/host-1/session/wt-1')).toEqual({
      hostId: 'host-1',
      worktreeId: 'wt-1'
    })
    expect(pageRouteWorkspace('/h/host%201/session/folder%3A%2Ftmp%2Fa')).toEqual({
      hostId: 'host 1',
      worktreeId: 'folder:/tmp/a'
    })
  })

  it('answers null for every other shape, so no other route is handed a workspace key', () => {
    for (const pathname of [
      '/h/host-1',
      '/h/host-1/tasks',
      '/h/host-1/files/wt-1',
      '/h/host-1/review/wt-1',
      '/h/host-1/files/preview/wt-1',
      '/h/host-1/session/',
      '/h//session/wt-1',
      'h/host-1/session/wt-1'
    ]) {
      expect(pageRouteWorkspace(pathname), pathname).toBeNull()
    }
  })

  it('answers null for a stray percent rather than throwing inside the init build', () => {
    expect(pageRouteWorkspace('/h/host-1/session/%zz')).toBeNull()
  })
})

describe('the allowlist narrowed to one session', () => {
  it("refuses another host's pinned list, which the shape check alone admits", () => {
    expect(isPageStorageKey('mio:pins:host-2')).toBe(true)
    expect(isPageStorageKeyForRoute('mio:pins:host-2', 'host-1', SESSION_ROUTE)).toBe(false)
  })

  it("refuses another workspace's chat tabs, which the shape check alone admits", () => {
    // Scope workspace keys so a page cannot rewrite its neighbor’s chat tabs.
    expect(isPageStorageKey('mio:nativeChatTabs:host-1:wt-2')).toBe(true)
    expect(
      isPageStorageKeyForRoute('mio:nativeChatTabs:host-1:wt-2', 'host-1', SESSION_ROUTE)
    ).toBe(false)
    expect(
      isPageStorageKeyForRoute('mio:nativeChatTabs:host-1:wt-1', 'host-1', SESSION_ROUTE)
    ).toBe(true)
  })

  it('refuses a workspace key on a route that names no workspace', () => {
    expect(isPageStorageKeyForRoute('mio:nativeChatTabs:host-1:wt-1', 'host-1', HOST_ROUTE)).toBe(
      false
    )
  })
})

describe('what init may carry', () => {
  it('keeps an ordinary value and names the oversized value it drops', () => {
    const held = {
      'mio:terminalTextScale': '1',
      'mio:mobileStructuredSendOperations:v1': 'x'.repeat(PAGE_STORAGE_MAX_VALUE_CHARS + 1)
    }
    const { entries, dropped } = pageStorageEntriesForInit(held)
    expect(Object.keys(entries)).toEqual(['mio:terminalTextScale'])
    expect(dropped).toEqual(['mio:mobileStructuredSendOperations:v1'])
  })

  it('keeps a value of exactly the bound, so the drop above discriminates', () => {
    const at = { 'mio:custom-accessory-keys': 'x'.repeat(PAGE_STORAGE_MAX_VALUE_CHARS) }
    expect(pageStorageEntriesForInit(at)).toEqual({ entries: at, dropped: [], oversize: [] })
  })
})

it('refreshes both session preferences in a mounted session page', async () => {
  const page = await import('../bridge/page-storage/page-async-storage')
  const keys = ['mio:newAgentSurface', 'mio:defaultSessionView']
  page.publishPageStorage(
    { 'mio:newAgentSurface': 'terminal' },
    () => true,
    'host-1',
    SESSION_ROUTE
  )
  page.refreshPageTerminalSettings(
    { 'mio:newAgentSurface': 'chat', 'mio:defaultSessionView': 'chat' },
    []
  )
  expect(await page.default.multiGet(keys)).toEqual([
    ['mio:newAgentSurface', 'chat'],
    ['mio:defaultSessionView', 'chat']
  ])
})
