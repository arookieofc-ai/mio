import { expect, it, vi } from 'vitest'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'

const state = vi.hoisted((): { browserPagesByWorkspace: Record<string, BrowserPage[]> } => ({
  browserPagesByWorkspace: {}
}))
vi.mock('@/store', () => ({ useAppStore: { getState: () => state } }))

const { clearBrowserFindQuery, consumeBrowserFindQuery, saveBrowserFindQuery } =
  await import('./browser-find-session')

function page(id: string): BrowserPage {
  return {
    id,
    workspaceId: 'ws',
    worktreeId: 'wt',
    url: 'about:blank',
    title: 'New Tab',
    loading: false,
    faviconUrl: null,
    canGoBack: false,
    canGoForward: false,
    loadError: null,
    createdAt: 1
  }
}

it('restores a parked Find query once after the pane is replaced', () => {
  state.browserPagesByWorkspace = { ws: [page('find-restore')] }
  saveBrowserFindQuery('find-restore', 'needle')
  expect(consumeBrowserFindQuery('find-restore')).toBe('needle')
  expect(consumeBrowserFindQuery('find-restore')).toBe('')
})

it('drops parked queries for pages that no longer exist and never parks missing pages', () => {
  state.browserPagesByWorkspace = { ws: [page('find-keep'), page('find-gone')] }
  saveBrowserFindQuery('find-keep', 'keep')
  saveBrowserFindQuery('find-gone', 'gone')
  state.browserPagesByWorkspace = { ws: [page('find-keep'), page('find-next')] }
  saveBrowserFindQuery('find-missing', 'missing')
  saveBrowserFindQuery('find-next', 'next')
  expect(consumeBrowserFindQuery('find-gone')).toBe('')
  expect(consumeBrowserFindQuery('find-keep')).toBe('keep')
  expect(consumeBrowserFindQuery('find-missing')).toBe('')
})

it('clears a parked query when its tab is deliberately closed', () => {
  state.browserPagesByWorkspace = { ws: [page('find-clear')] }
  saveBrowserFindQuery('find-clear', 'needle')
  clearBrowserFindQuery('find-clear')
  expect(consumeBrowserFindQuery('find-clear')).toBe('')
})
