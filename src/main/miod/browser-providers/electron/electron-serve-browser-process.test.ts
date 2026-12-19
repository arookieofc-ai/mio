import { beforeEach, expect, it, vi } from 'vitest'
import type { RuntimeBrowserCommandHost } from '../../../runtime/browser/commands/browser-command-contracts'
import type { RuntimeBrowserCommands } from '../../../runtime/browser/commands/browser-commands'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { isRecord } from '../../../../shared/validation/is-record'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { sendMiodSidecarRequest } from '../miod-sidecar-runtime-client'
import { RuntimeBrowserPageRegistry } from '../../../runtime/browser/client-pages/runtime-browser-page-registry'
import { ServeBrowserTabs } from '../../../runtime/browser/headless/serve-browser-tabs'
import { ElectronServeBrowserProcess } from './electron-serve-browser-process'

vi.mock('../miod-sidecar-runtime-client', () => ({
  sendMiodSidecarRequest: vi.fn()
}))

const WORKTREE_ID = 'repo:wt'

function layoutHostFixture() {
  let layout: WorkspaceSessionState = {
    activeRepoId: null,
    activeWorktreeId: null,
    activeTabId: null,
    tabsByWorktree: {},
    terminalLayoutsByTabId: {}
  }
  const serveBrowserTabs = new ServeBrowserTabs({
    backend: () => null,
    canWriteLayout: () => true,
    livePageIds: () => new Set(),
    savedWorktreeIds: () => [WORKTREE_ID],
    session: () => layout,
    hostId: () => LOCAL_EXECUTION_HOST_ID,
    save: (_worktreeId, session) => {
      layout = session
    }
  })
  const pages = new RuntimeBrowserPageRegistry()
  const host: RuntimeBrowserCommandHost = {
    getRuntimeId: () => 'fixture-runtime',
    getAgentBrowserBridge: () => null,
    resolveWorkspaceSelector: async (selector) => ({ id: selector }),
    resolveBrowserWorkspace: async (selector) => ({ id: selector }),
    resolveBrowserNetworkExecutionHost: () => {
      throw new Error('Network execution host is unused in the layout fixture')
    },
    getBrowserHostLeaseRegistry: () => {
      throw new Error('Lease registry is unused in the layout fixture')
    },
    getBrowserHostRequestRegistry: () => {
      throw new Error('Request registry is unused in the layout fixture')
    },
    getRuntimeBrowserPageRegistry: () => pages,
    getAuthoritativeWindow: () => {
      throw new Error('The layout fixture has no authoritative window')
    },
    getAvailableAuthoritativeWindow: () => null,
    getOffscreenBrowserBackend: () => null,
    markHeadlessBrowserSessionTabActive: vi.fn(async () => {}),
    notifyHeadlessBrowserSessionTabsChanged: vi.fn(),
    retireRuntimeOwnedBrowserSessionTab: (worktreeId, browserPageId) =>
      serveBrowserTabs.closed(worktreeId, browserPageId),
    serveBrowserTabs
  }
  const savedPageIds = () =>
    (layout.browserTabsByWorktree?.[WORKTREE_ID] ?? []).map((tab) => tab.id)
  const savedProfiles = () =>
    Object.fromEntries(
      (layout.browserTabsByWorktree?.[WORKTREE_ID] ?? []).map((tab) => [
        tab.id,
        tab.sessionProfileId ?? null
      ])
    )
  return { host, savedPageIds, savedProfiles }
}

function runningSidecar(): ElectronServeBrowserProcess {
  const sidecar = new ElectronServeBrowserProcess('/fixture/mio', '/fixture/user-data')
  sidecar['metadata'] = {
    runtimeId: 'sidecar-runtime',
    pid: process.pid,
    transports: [{ kind: 'unix', endpoint: '/fixture/socket' }],
    authToken: null,
    startedAt: 1
  }
  return sidecar
}

beforeEach(() => {
  vi.mocked(sendMiodSidecarRequest).mockReset()
})

it('persists a sidecar-created tab and closes its saved row after the live page registry is gone', async () => {
  const { host, savedPageIds } = layoutHostFixture()
  const sidecar = runningSidecar()
  const commands: RuntimeBrowserCommands = sidecar.createCommands(host)
  vi.mocked(sendMiodSidecarRequest).mockImplementationOnce(async () => {
    expect(savedPageIds()).toEqual(['desktop-page-1'])
    return { browserPageId: 'sidecar-minted-1' }
  })
  const create = () =>
    commands.browserTabCreate({
      worktree: WORKTREE_ID,
      page: 'desktop-page-1',
      profileId: 'default',
      url: 'https://one.test',
      activate: false
    })
  const [created, concurrent] = await Promise.all([create(), create()])

  expect(created.browserPageId).toBe('desktop-page-1')
  expect(concurrent.browserPageId).toBe(created.browserPageId)
  expect(savedPageIds()).toEqual(['desktop-page-1'])

  // A sidecar restart drops every live page while the workspace layout retains the tab.
  sidecar['tabs'].clear()
  const closed = await commands.browserTabClose({ page: 'desktop-page-1' })

  expect(closed).toEqual({ closed: true })
  expect(savedPageIds()).toEqual([])
})

it('pins the resolved profile to each saved tab across overrides and deletion', async () => {
  const { host, savedProfiles } = layoutHostFixture()
  const commands = runningSidecar().createCommands(host)
  let selected: string | null = 'work'
  let pageId = 0
  vi.mocked(sendMiodSidecarRequest).mockImplementation(async (_metadata, method) => {
    if (method === 'browser.profileList') {
      return { defaultProfileId: selected }
    }
    if (method === 'browser.profileDelete') {
      selected = null
      return { deleted: true, profileId: 'work' }
    }
    return { browserPageId: String(++pageId) }
  })
  const open = (page: string, profileId?: string) =>
    commands.browserTabCreate({ worktree: WORKTREE_ID, page, profileId })
  await open('inherited')
  await open('builtin', 'default')
  await open('override', 'other')
  await commands.browserProfileDelete({ profileId: 'work' })
  await open('after-deletion')

  expect(savedProfiles()).toEqual({
    inherited: 'work',
    builtin: null,
    override: 'other',
    'after-deletion': null
  })
})

it('rolls back a failed sidecar start and allows the same page to be retried', async () => {
  const { host, savedPageIds } = layoutHostFixture()
  const commands = runningSidecar().createCommands(host)
  const create = () =>
    commands.browserTabCreate({ worktree: WORKTREE_ID, page: 'retry', profileId: 'default' })
  vi.mocked(sendMiodSidecarRequest).mockRejectedValueOnce(new Error('startup failed'))
  await expect(create()).rejects.toThrow('startup failed')
  expect(savedPageIds()).toEqual([])
  vi.mocked(sendMiodSidecarRequest).mockResolvedValueOnce({ browserPageId: 'new-id' })
  await create()
  expect(savedPageIds()).toEqual(['retry'])
})

it('keeps a tab closed when the pending sidecar page starts late', async () => {
  const { host, savedPageIds } = layoutHostFixture()
  const sidecar = runningSidecar()
  const commands = sidecar.createCommands(host)
  const livePages = new Set<string>()
  vi.mocked(sendMiodSidecarRequest).mockImplementation(async (_metadata, method, params) => {
    if (method === 'browser.tabClose') {
      if (!isRecord(params) || typeof params.page !== 'string') {
        throw new Error('Expected page in browser.tabClose params')
      }
      return { closed: livePages.delete(params.page) }
    }
    await commands.browserTabClose({ page: 'closing' })
    livePages.add('late')
    return { browserPageId: 'late' }
  })
  const create = commands.browserTabCreate({
    worktree: WORKTREE_ID,
    page: 'closing',
    profileId: 'default'
  })
  await expect(create).rejects.toMatchObject({ code: 'browser_tab_closed' })
  expect(savedPageIds()).toEqual([])
  expect(sidecar.sessionTabsForWorktree(WORKTREE_ID)).toEqual([])
  expect(livePages.size).toBe(0)
})
