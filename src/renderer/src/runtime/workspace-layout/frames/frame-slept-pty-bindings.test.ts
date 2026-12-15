import { describe, expect, it } from 'vitest'
import {
  frameSleptPtyBindingsPatch,
  type WorkspaceLayoutCache
} from '@/store/workspace-layout/workspace-layout-cache'
import type { PublishedPane } from '../../../../../shared/workspace-layout/published-layout/workspace-layout-published'

function cacheOf(panesByTab: Record<string, PublishedPane[]>): WorkspaceLayoutCache {
  return {
    ws: {
      worktreeId: 'ws',
      groups: [],
      tabs: Object.entries(panesByTab).map(([id, panes]) => ({
        id,
        kind: 'terminal',
        entityId: id,
        executionHostId: 'runtime:env',
        createdAt: 1,
        customTitle: null,
        color: null,
        terminal: { root: null, panes }
      })),
      editorFiles: [],
      browserTabs: []
    }
  }
}

const row = (id: string) => ({
  id,
  worktreeId: 'ws',
  ptyId: null,
  title: id,
  customTitle: null,
  color: null,
  sortOrder: 0,
  createdAt: 1
})

describe('frameSleptPtyBindingsPatch', () => {
  it('drops fully slept tabs from live activity while keeping wake hints and held tabs intact', () => {
    const cache = cacheOf({
      slept: [{ leafId: 'a', status: 'sleeping' }],
      held: [{ leafId: 'b', status: 'sleeping' }]
    })
    const patch = frameSleptPtyBindingsPatch(
      {
        tabsByWorktree: { ws: [row('slept'), row('held')] },
        ptyIdsByTabId: { slept: ['pty-a'], held: ['pty-b'] },
        terminalLayoutsByTabId: {}
      },
      cache,
      ['ws'],
      (_key, tabId) => tabId === 'held'
    )

    expect(patch).toEqual({ ptyIdsByTabId: { slept: [], held: ['pty-b'] } })
  })

  it('drops only sleeping panes in split tabs using pre-frame leaf bindings', () => {
    const cache = cacheOf({
      t: [
        { leafId: 'a', status: 'sleeping' },
        { leafId: 'b', status: 'starting' }
      ]
    })
    const preFrameLayouts = {
      t: {
        root: null,
        activeLeafId: null,
        expandedLeafId: null,
        ptyIdsByLeafId: { a: 'pty-a', b: 'pty-b' }
      }
    }
    const patch = frameSleptPtyBindingsPatch(
      {
        tabsByWorktree: { ws: [row('t')] },
        ptyIdsByTabId: { t: ['pty-a', 'pty-b'] },
        terminalLayoutsByTabId: {
          t: { root: null, activeLeafId: null, expandedLeafId: null, ptyIdsByLeafId: {} }
        }
      },
      cache,
      ['ws'],
      () => false,
      preFrameLayouts
    )
    expect(patch).toEqual({ ptyIdsByTabId: { t: ['pty-b'] } })

    const liveCache = cacheOf({
      t: [
        { leafId: 'a', status: 'sleeping', ptyId: 'pty-a' },
        { leafId: 'c', ptyId: 'pty-c' }
      ]
    })
    expect(
      frameSleptPtyBindingsPatch(
        {
          tabsByWorktree: { ws: [row('t')] },
          ptyIdsByTabId: { t: ['pty-a', 'pty-c'] },
          terminalLayoutsByTabId: {}
        },
        liveCache,
        ['ws']
      )
    ).toEqual({ ptyIdsByTabId: { t: ['pty-c'] } })
  })

  it('leaves fully live and frameless tabs untouched', () => {
    const cache = cacheOf({
      live: [{ leafId: 'a', ptyId: 'pty-a' }]
    })
    const state = {
      tabsByWorktree: { ws: [row('live'), row('gone')] },
      ptyIdsByTabId: { live: ['pty-a'], gone: ['pty-g'] },
      terminalLayoutsByTabId: {}
    }
    expect(frameSleptPtyBindingsPatch(state, cache, ['ws'])).toEqual({})
  })
})
