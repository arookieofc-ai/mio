import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeWorktreePsSummary } from '../../../../shared/worktree/catalog/runtime-worktree-contracts'
import { MioRuntimeService } from '../../mio-runtime'
import {
  buildRuntimeWorktreeSummaryPathIndex,
  createRuntimeWorktreePsSummaryLookup
} from '../../workspaces/process-listing/runtime-worktree-summary-paths'
import { projectStructuredSessionTab } from './structured-session-tab-publication'

const NFD_DIR = 'ア\u30d5\u309aリ'
const NFC_DIR = 'ア\u30d7リ'
const NFC_WORKTREE = `repo-1::/v/${NFC_DIR}/task`
const NFD_WORKTREE = `repo-1::/v/${NFD_DIR}/task`
const LEAF = '11111111-1111-4111-8111-111111111111'
const TERMINAL_TAB = `tab::${LEAF}`
const SESSION_ID = 'sess-claude-1'

function rendererSnapshot(worktree: string): RuntimeMobileSessionTabsSnapshot {
  return {
    worktree,
    publicationEpoch: 'renderer-1',
    snapshotVersion: 1,
    activeGroupId: null,
    activeTabId: TERMINAL_TAB,
    activeTabType: 'terminal',
    tabs: [
      {
        type: 'terminal',
        id: TERMINAL_TAB,
        parentTabId: 'tab',
        leafId: LEAF,
        ptyId: 'pty-1',
        title: 'zsh',
        isActive: true
      }
    ]
  }
}

async function publishRendererGraph(runtime: MioRuntimeService, worktree: string): Promise<void> {
  await runtime.syncWindowGraph(1, {
    tabs: [
      {
        tabId: 'tab',
        worktreeId: worktree,
        title: 'zsh',
        activeLeafId: LEAF,
        layout: null
      }
    ],
    leaves: [
      {
        tabId: 'tab',
        worktreeId: worktree,
        leafId: LEAF,
        paneRuntimeId: 1,
        ptyId: 'pty-1',
        paneTitle: 'zsh'
      }
    ],
    mobileSessionTabs: [rendererSnapshot(worktree)]
  })
}

function createRuntime(connectionId?: string): MioRuntimeService {
  const repo = {
    id: 'repo-1',
    path: `/v/${NFC_DIR}`,
    displayName: NFC_DIR,
    badgeColor: '',
    addedAt: 0,
    ...(connectionId ? { connectionId } : {})
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only repo lookup methods are read by session-tab snapshot alias routing.
  const runtime = new MioRuntimeService({
    getRepo: (id: string) => (id === repo.id ? repo : undefined),
    getRepos: () => [repo]
  } as never)
  runtime.attachWindow(1)
  return runtime
}

describe('structured session snapshot worktree alias unification', () => {
  const realPlatform = process.platform
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
  })
  afterEach(() => {
    Object.defineProperty(process, 'platform', { configurable: true, value: realPlatform })
  })

  it('keeps NFD and NFC worktrees as separate snapshots on linux, where they are different directories', async () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' })
    const projectNfdChat = (runtime: MioRuntimeService): void =>
      projectStructuredSessionTab(
        runtime,
        { workspaceId: NFD_WORKTREE, sessionId: SESSION_ID, agent: 'claude', activate: false },
        () => {}
      )
    const publishedFirst = createRuntime()
    await publishRendererGraph(publishedFirst, NFC_WORKTREE)
    projectNfdChat(publishedFirst)
    const restoredFirst = createRuntime()
    projectNfdChat(restoredFirst)
    await publishRendererGraph(restoredFirst, NFC_WORKTREE)

    for (const runtime of [publishedFirst, restoredFirst]) {
      const tabTypes = (id: string) =>
        runtime.mobileSessionTabsByWorktree.get(id)?.tabs.map((tab) => tab.type)
      expect(tabTypes(NFC_WORKTREE)).toEqual(['terminal'])
      expect(tabTypes(NFD_WORKTREE)).toEqual(['agent-session'])
    }
  })

  it('merges a projected chat tab into the existing NFC renderer snapshot instead of splitting by NFD spelling', async () => {
    const runtime = createRuntime()
    await publishRendererGraph(runtime, NFC_WORKTREE)

    projectStructuredSessionTab(
      runtime,
      {
        workspaceId: NFD_WORKTREE,
        sessionId: SESSION_ID,
        agent: 'claude',
        activate: false
      },
      () => {}
    )

    expect([...runtime.mobileSessionTabsByWorktree.keys()]).toEqual([NFC_WORKTREE])

    const byNfc = await runtime.listMobileSessionTabs(`id:${NFC_WORKTREE}`)
    const byNfd = await runtime.listMobileSessionTabs(`id:${NFD_WORKTREE}`)
    expect(byNfc.worktree).toBe(NFC_WORKTREE)
    expect(byNfd.worktree).toBe(NFC_WORKTREE)
    expect(byNfc.tabs.map((tab) => tab.type)).toEqual(['terminal', 'agent-session'])
    expect(byNfd.tabs.map((tab) => tab.type)).toEqual(['terminal', 'agent-session'])

    const reopened = await runtime.reopenMobileSessionTabForClient(
      NFD_WORKTREE,
      SESSION_ID,
      'phone-1'
    )
    expect(reopened).toBe(true)
  })

  it('absorbs a startup-restored NFD chat snapshot when the renderer publishes the NFC spelling', async () => {
    const runtime = createRuntime()

    projectStructuredSessionTab(
      runtime,
      {
        workspaceId: NFD_WORKTREE,
        sessionId: SESSION_ID,
        agent: 'claude',
        activate: false
      },
      () => {}
    )
    expect([...runtime.mobileSessionTabsByWorktree.keys()]).toEqual([NFD_WORKTREE])

    await publishRendererGraph(runtime, NFC_WORKTREE)

    expect([...runtime.mobileSessionTabsByWorktree.keys()]).toEqual([NFC_WORKTREE])
    const listed = await runtime.listMobileSessionTabs(`id:${NFC_WORKTREE}`)
    expect(listed.tabs.map((tab) => tab.type)).toEqual(['agent-session', 'terminal'])
    const byNfd = await runtime.listMobileSessionTabs(`id:${NFD_WORKTREE}`)
    expect(byNfd.worktree).toBe(NFC_WORKTREE)
    expect(byNfd.tabs.map((tab) => tab.type)).toEqual(['agent-session', 'terminal'])
  })

  it('never merges a local structured chat tab into an SSH workspace snapshot with an equivalent path', async () => {
    const runtime = createRuntime('ssh-box')
    await publishRendererGraph(runtime, NFC_WORKTREE)

    projectStructuredSessionTab(
      runtime,
      {
        workspaceId: NFD_WORKTREE,
        sessionId: SESSION_ID,
        agent: 'claude',
        activate: false
      },
      () => {}
    )

    expect([...runtime.mobileSessionTabsByWorktree.keys()].sort()).toEqual(
      [NFC_WORKTREE, NFD_WORKTREE].sort()
    )
    expect(runtime.mobileSessionTabsByWorktree.get(NFC_WORKTREE)?.tabs.map((t) => t.type)).toEqual([
      'terminal'
    ])
    expect(runtime.mobileSessionTabsByWorktree.get(NFD_WORKTREE)?.tabs.map((t) => t.type)).toEqual([
      'agent-session'
    ])
  })

  it('matches NFD worktree.ps agent rows onto NFC summaries on darwin but keeps linux byte-exact', () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: summary path indexing reads only worktreeId, repoId, path, hostId, and workspaceKind.
    const summary = {
      worktreeId: NFC_WORKTREE,
      repoId: 'repo-1',
      path: `/v/${NFC_DIR}/task`,
      hostId: 'local',
      workspaceKind: 'git-worktree'
    } as unknown as RuntimeWorktreePsSummary
    const summaries = new Map([[summary.worktreeId, summary]])

    const darwinLookup = createRuntimeWorktreePsSummaryLookup(
      summaries,
      buildRuntimeWorktreeSummaryPathIndex(summaries, new Map([['repo-1', 'darwin']]))
    )
    expect(darwinLookup(NFD_WORKTREE, 'local')).toBe(summary)

    const linuxLookup = createRuntimeWorktreePsSummaryLookup(
      summaries,
      buildRuntimeWorktreeSummaryPathIndex(summaries, new Map([['repo-1', 'linux']]))
    )
    expect(linuxLookup(NFD_WORKTREE, 'local')).toBeNull()
  })

  it('reclaims empty headless backslash ghost snapshots on renderer sync so alias lookups hit canonical worktree', async () => {
    const winForward = 'repo-1::D:/code/orca'
    const winBackslash = 'repo-1::D:\\code\\orca'
    const runtime = createRuntime()
    // Seed an empty headless ghost snapshot under the legacy Windows backslash spelling.
    runtime.storeMobileSessionSnapshot(winBackslash, {
      worktree: winBackslash,
      publicationEpoch: 'headless-hydrated:ghost',
      snapshotVersion: 1,
      activeGroupId: 'ghost-group',
      activeTabId: null,
      activeTabType: null,
      tabGroups: [{ id: 'ghost-group', activeTabId: null, tabOrder: [] }],
      tabs: []
    })
    expect(runtime.mobileSessionTabsByWorktree.has(winBackslash)).toBe(true)

    await publishRendererGraph(runtime, winForward)
    projectStructuredSessionTab(
      runtime,
      { workspaceId: winBackslash, sessionId: SESSION_ID, agent: 'codex', activate: false },
      () => {}
    )

    expect([...runtime.mobileSessionTabsByWorktree.keys()]).toEqual([winForward])
    expect(runtime.resolveLocalStructuredSessionSnapshotWorktreeId(winBackslash)).toBe(winForward)
    expect(runtime.getExplicitSessionWorktreeIdSelector(`id:${winBackslash}`)).toBe(winForward)
    const listed = await runtime.listMobileSessionTabs(`id:${winBackslash}`)
    expect(listed.worktree).toBe(winForward)
    expect(listed.tabs.map((tab) => tab.type)).toEqual(['terminal', 'agent-session'])
  })

  it('folds split Windows backslash tabGroups during headless hydration instead of creating a duplicate ghost snapshot', async () => {
    const winForward = 'repo-1::D:/code/orca'
    const winBackslash = 'repo-1::D:\\code\\orca'
    const repo = {
      id: 'repo-1',
      path: 'D:/code/orca',
      displayName: 'orca',
      badgeColor: '',
      addedAt: 0
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: headless hydration reads only getRepo, getRepos, getWorkspaceSession, and getSettings.
    const runtime = new MioRuntimeService({
      getRepo: (id: string) => (id === repo.id ? repo : undefined),
      getRepos: () => [repo],
      getSettings: () => ({}),
      getWorkspaceSession: () => ({
        activeRepoId: 'repo-1',
        activeWorktreeId: winForward,
        activeTabId: 'term-1',
        tabsByWorktree: {
          [winForward]: [
            {
              id: 'term-1',
              worktreeId: winForward,
              title: 'pwsh',
              customTitle: null,
              color: null,
              sortOrder: 0,
              createdAt: 1
            }
          ]
        },
        terminalLayoutsByTabId: {},
        tabGroups: {
          [winForward]: [
            {
              id: 'group-canonical',
              worktreeId: winForward,
              activeTabId: 'term-1',
              tabOrder: ['term-1']
            }
          ],
          [winBackslash]: [
            { id: 'group-ghost', worktreeId: winBackslash, activeTabId: null, tabOrder: [] }
          ]
        },
        tabGroupLayouts: {
          [winForward]: { type: 'leaf', groupId: 'group-canonical' },
          [winBackslash]: { type: 'leaf', groupId: 'group-ghost' }
        },
        activeGroupIdByWorktree: {
          [winForward]: 'group-canonical',
          [winBackslash]: 'group-ghost'
        }
      })
    } as never)

    runtime.hydrateHeadlessMobileSessionTabsFromWorkspaceSession()

    expect([...runtime.mobileSessionTabsByWorktree.keys()]).toEqual([winForward])
    expect(runtime.mobileSessionTabsByWorktree.has(winBackslash)).toBe(false)
    expect(runtime.resolveLocalStructuredSessionSnapshotWorktreeId(winBackslash)).toBe(winForward)
    expect(runtime.getExplicitSessionWorktreeIdSelector(`id:${winBackslash}`)).toBe(winForward)
  })
})
