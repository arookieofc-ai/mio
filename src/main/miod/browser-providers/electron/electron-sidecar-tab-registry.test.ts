import { expect, it } from 'vitest'
import { ElectronSidecarTabRegistry } from './electron-sidecar-tab-registry'
import { projectSidecarSessionTabs } from './electron-sidecar-session-tabs'

it('reports the worktree miod tracks for sidecar tabs, popups and profile results', () => {
  const tabs = new ElectronSidecarTabRegistry()
  tabs.register('sidecar-page', 'public-page', 'workspace-a')

  expect(
    tabs.reconcileTabs([
      { browserPageId: 'sidecar-page', worktreeId: null },
      { browserPageId: 'popup', openerBrowserPageId: 'sidecar-page', worktreeId: null },
      { browserPageId: 'unscoped', worktreeId: null }
    ])
  ).toEqual([
    { browserPageId: 'public-page', worktreeId: 'workspace-a', index: 0 },
    {
      browserPageId: 'popup',
      openerBrowserPageId: 'public-page',
      worktreeId: 'workspace-a',
      index: 1
    },
    { browserPageId: 'unscoped', worktreeId: null, index: 2 }
  ])
  expect(
    tabs.rewriteResult({ browserPageId: 'sidecar-page', worktreeId: null, profileId: 'default' })
  ).toEqual({ browserPageId: 'public-page', worktreeId: 'workspace-a', profileId: 'default' })
})

it('reconciles sidecar metadata and projects only the live worktree tabs', () => {
  const tabs = new ElectronSidecarTabRegistry()
  tabs.register('sidecar-a', 'public-a', 'workspace-a')
  tabs.register('sidecar-b', 'public-b', 'workspace-b')
  const changed: string[] = []
  const removed: string[] = []
  const listed = tabs.reconcileTabs(
    [
      {
        browserPageId: 'sidecar-a',
        worktreeId: null,
        url: 'https://example.test/docs',
        title: 'Docs',
        active: false,
        loading: true,
        canGoBack: true,
        canGoForward: true,
        profileId: 'work'
      },
      { browserPageId: 'sidecar-b', worktreeId: null }
    ],
    undefined,
    {
      onRemoved: (page) => removed.push(page.publicPageId),
      onChangedWorktree: (id) => changed.push(id)
    }
  )
  expect(listed.map((tab) => [tab.browserPageId, tab.worktreeId])).toEqual([
    ['public-a', 'workspace-a'],
    ['public-b', 'workspace-b']
  ])
  expect(changed).toEqual(['workspace-a'])
  expect(removed).toEqual([])
  expect(projectSidecarSessionTabs(tabs, 'workspace-a')).toEqual([
    expect.objectContaining({
      id: 'public-a',
      browserPageId: 'public-a',
      title: 'Docs',
      url: 'https://example.test/docs',
      browserProfileId: 'work',
      loading: true,
      canGoBack: true,
      canGoForward: true,
      isActive: true
    })
  ])

  const reconciled = tabs.reconcileTabs(
    [{ browserPageId: 'sidecar-b', worktreeId: null }],
    undefined,
    {
      onRemoved: (page) => removed.push(page.publicPageId),
      onChangedWorktree: (id) => changed.push(id)
    }
  )
  expect(reconciled.map((tab) => tab.browserPageId)).toEqual(['public-b'])
  expect(removed).toEqual(['public-a'])
  expect(projectSidecarSessionTabs(tabs, 'workspace-a')).toEqual([])
})
