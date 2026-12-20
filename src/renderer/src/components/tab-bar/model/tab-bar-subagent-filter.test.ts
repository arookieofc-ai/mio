import { describe, expect, it } from 'vitest'
import {
  chatPaneKey,
  structuredAgentSessionTabId
} from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { AcceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { toWebTerminalSurfaceTabId } from '../../../../../shared/workspace-layout/terminal-surface-id'
import type { TabBarItem } from './tab-bar-item-model'
import {
  filterSubagentTabBarItems,
  isHiddenSubagentTab,
  selectHiddenSubagentTabMatchers
} from './tab-bar-subagent-filter'

function makeAgentSessionTab(
  id: string,
  entityId: string,
  isPinned = false
): Tab & { contentType: 'agent-session' } {
  return {
    id,
    entityId,
    groupId: 'group-1',
    worktreeId: 'wt-1',
    contentType: 'agent-session',
    label: id,
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1,
    isPinned
  }
}

function makeTerminalTab(id: string, isPinned = false): TerminalTab & { unifiedTabId: string } {
  return {
    id,
    unifiedTabId: `unified-${id}`,
    ptyId: null,
    worktreeId: 'wt-1',
    title: id,
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: 1,
    isPinned
  }
}

describe('tab-bar-subagent-filter', () => {
  it('hides agent-session and terminal subagent workers while keeping parent, pinned, and non-worker tabs', () => {
    const parentTab = makeAgentSessionTab('tab-parent', 'session-parent')
    const workerChatTab = makeAgentSessionTab('tab-worker-chat', 'session-worker-1')
    const pinnedWorkerTab = makeAgentSessionTab('tab-pinned-worker', 'session-worker-pinned', true)
    const workerTerminal = makeTerminalTab('term-worker-1')
    const plainTerminal = makeTerminalTab('term-plain')

    const items: TabBarItem[] = [
      {
        type: 'agent-session',
        id: parentTab.id,
        unifiedTabId: parentTab.id,
        isPinned: false,
        data: parentTab
      },
      {
        type: 'agent-session',
        id: workerChatTab.id,
        unifiedTabId: workerChatTab.id,
        isPinned: false,
        data: workerChatTab
      },
      {
        type: 'agent-session',
        id: pinnedWorkerTab.id,
        unifiedTabId: pinnedWorkerTab.id,
        isPinned: true,
        data: pinnedWorkerTab
      },
      {
        type: 'terminal',
        id: workerTerminal.id,
        unifiedTabId: workerTerminal.unifiedTabId,
        isPinned: false,
        data: workerTerminal
      },
      {
        type: 'terminal',
        id: plainTerminal.id,
        unifiedTabId: plainTerminal.unifiedTabId,
        isPinned: false,
        data: plainTerminal
      }
    ]

    const orchestration: Record<string, AgentStatusOrchestrationContext> = {
      [chatPaneKey('session-worker-1')]: {
        taskId: 'task-1',
        dispatchId: 'ctx-1',
        parentPaneKey: chatPaneKey('session-parent')
      },
      [chatPaneKey('session-worker-pinned')]: {
        taskId: 'task-2',
        dispatchId: 'ctx-2',
        parentPaneKey: chatPaneKey('session-parent')
      },
      'term-worker-1:11111111-1111-4111-8111-111111111111': {
        taskId: 'task-3',
        dispatchId: 'ctx-3',
        coordinatorHandle: 'term_coord'
      }
    }

    const filtered = filterSubagentTabBarItems(items, orchestration)
    expect(filtered.map((item) => item.id)).toEqual([
      'tab-parent',
      'tab-pinned-worker',
      'term-plain'
    ])
    expect(isHiddenSubagentTab(workerChatTab, orchestration)).toBe(true)
    expect(isHiddenSubagentTab(parentTab, orchestration)).toBe(false)
    expect(isHiddenSubagentTab(pinnedWorkerTab, orchestration)).toBe(false)
    expect(
      isHiddenSubagentTab(
        {
          id: 'unified-term-worker-1',
          entityId: 'term-worker-1',
          contentType: 'terminal',
          isPinned: false
        },
        orchestration
      )
    ).toBe(true)
  })

  it('keeps array identity and ignores self-parented or parentless orchestration entries', () => {
    const parentTab = makeAgentSessionTab('tab-parent', 'session-parent')
    const standaloneTab = makeAgentSessionTab('tab-standalone', 'session-standalone')
    const items: TabBarItem[] = [
      {
        type: 'agent-session',
        id: parentTab.id,
        unifiedTabId: parentTab.id,
        isPinned: false,
        data: parentTab
      },
      {
        type: 'agent-session',
        id: standaloneTab.id,
        unifiedTabId: standaloneTab.id,
        isPinned: false,
        data: standaloneTab
      }
    ]

    const orchestration: Record<string, AgentStatusOrchestrationContext> = {
      [chatPaneKey('session-parent')]: {
        taskId: 'task-self',
        dispatchId: 'ctx-self',
        parentPaneKey: chatPaneKey('session-parent')
      },
      [chatPaneKey('session-standalone')]: {
        taskId: 'task-standalone',
        dispatchId: 'ctx-standalone'
      }
    }

    expect(filterSubagentTabBarItems(items, orchestration)).toBe(items)
  })

  it('hides structured workers addressed by their stable worker pane key, including slot tabs', () => {
    const workerSessionId = 'session-worker-stable'
    const workerChatTab = makeAgentSessionTab('chat-tab-worker', workerSessionId)
    const parentChatTab = makeAgentSessionTab(
      structuredAgentSessionTabId('session-parent'),
      'session-parent'
    )
    const items: TabBarItem[] = [
      {
        type: 'agent-session',
        id: parentChatTab.id,
        unifiedTabId: parentChatTab.id,
        isPinned: false,
        data: parentChatTab
      },
      {
        type: 'agent-session',
        id: workerChatTab.id,
        unifiedTabId: workerChatTab.id,
        isPinned: false,
        data: workerChatTab
      }
    ]
    const workerPaneKey = makePaneKey(
      structuredAgentSessionTabId(workerSessionId),
      '11111111-1111-4111-8111-111111111111'
    )
    const orchestration: Record<string, AgentStatusOrchestrationContext> = {
      [workerPaneKey]: {
        taskId: 'task-stable-worker',
        dispatchId: 'ctx-stable-worker',
        parentPaneKey: chatPaneKey('session-parent')
      }
    }

    expect(filterSubagentTabBarItems(items, orchestration).map((item) => item.id)).toEqual([
      parentChatTab.id
    ])
    expect(isHiddenSubagentTab(workerChatTab, orchestration)).toBe(true)
    expect(isHiddenSubagentTab(parentChatTab, orchestration)).toBe(false)
  })

  it('hides host-marked isSubagent tabs even with empty orchestration maps while keeping pinned tabs', () => {
    const subagentTab: Tab & { contentType: 'agent-session' } = {
      ...makeAgentSessionTab('tab-worker-marked', 'session-worker-marked'),
      isSubagent: true
    }
    const pinnedSubagentTab: Tab & { contentType: 'agent-session' } = {
      ...makeAgentSessionTab('tab-worker-marked-pinned', 'session-worker-marked-pinned', true),
      isSubagent: true
    }
    const items: TabBarItem[] = [
      {
        type: 'agent-session',
        id: subagentTab.id,
        unifiedTabId: subagentTab.id,
        isPinned: false,
        data: subagentTab
      },
      {
        type: 'agent-session',
        id: pinnedSubagentTab.id,
        unifiedTabId: pinnedSubagentTab.id,
        isPinned: true,
        data: pinnedSubagentTab
      }
    ]

    expect(filterSubagentTabBarItems(items, {}).map((item) => item.id)).toEqual([
      pinnedSubagentTab.id
    ])
    expect(isHiddenSubagentTab(subagentTab, {})).toBe(true)
    expect(isHiddenSubagentTab(pinnedSubagentTab, {})).toBe(false)
  })

  it('collects raw remote workers, mirrored remote terminals, and live hook workers while staying stable across unrelated ticks', () => {
    const remoteWorkerSession = 'session-remote-worker'
    const remoteTerminalId = 'term-remote-worker'
    const remoteTerminalPane = makePaneKey(remoteTerminalId, '22222222-2222-4222-8222-222222222222')
    const hookWorkerPane = makePaneKey('term-hook-worker', '33333333-3333-4333-8333-333333333333')
    const selfMintedPane = makePaneKey(
      structuredAgentSessionTabId('session-self'),
      '44444444-4444-4444-8444-444444444444'
    )
    const liveStatus = new AcceptedAgentStatuses(
      new Map([
        [
          hookWorkerPane,
          {
            paneKey: hookWorkerPane,
            state: 'working',
            prompt: 'review',
            updatedAt: 1,
            stateStartedAt: 1,
            stateHistory: [],
            orchestration: {
              taskId: 'task-hook',
              dispatchId: 'ctx-hook',
              parentPaneKey: chatPaneKey('session-parent')
            }
          }
        ]
      ])
    )
    const state = {
      unifiedTabsByWorktree: {},
      runtimeAgentOrchestrationByPaneKey: {
        // Self-parented across minted vs canonical pane key must not hide the coordinator.
        [selfMintedPane]: {
          taskId: 'task-self',
          dispatchId: 'ctx-self',
          parentPaneKey: chatPaneKey('session-self')
        }
      },
      remoteAgentOrchestrationByHost: {
        'runtime:env-remote': {
          [chatPaneKey(remoteWorkerSession)]: {
            taskId: 'task-remote-chat',
            dispatchId: 'ctx-remote-chat',
            parentPaneKey: chatPaneKey('session-closed-parent')
          },
          [remoteTerminalPane]: {
            taskId: 'task-remote-term',
            dispatchId: 'ctx-remote-term',
            parentPaneKey: chatPaneKey('session-closed-parent')
          }
        }
      },
      agentStatusByPaneKey: liveStatus
    }

    const matchers = selectHiddenSubagentTabMatchers(state)
    expect(isHiddenSubagentTab(makeAgentSessionTab('tab-r', remoteWorkerSession), matchers)).toBe(
      true
    )
    expect(
      isHiddenSubagentTab(
        {
          id: `unified-${toWebTerminalSurfaceTabId(remoteTerminalId)}`,
          entityId: toWebTerminalSurfaceTabId(remoteTerminalId),
          contentType: 'terminal',
          isPinned: false
        },
        matchers
      )
    ).toBe(true)
    expect(
      isHiddenSubagentTab(
        {
          id: 'unified-term-hook-worker',
          entityId: 'term-hook-worker',
          contentType: 'terminal',
          isPinned: false
        },
        matchers
      )
    ).toBe(true)
    expect(isHiddenSubagentTab(makeAgentSessionTab('tab-self', 'session-self'), matchers)).toBe(
      false
    )

    // Unrelated status ticks keep matcher reference identity stable so TabBar does not re-render.
    const nextLiveStatus = liveStatus.replace([
      [
        chatPaneKey('session-unrelated'),
        {
          paneKey: chatPaneKey('session-unrelated'),
          state: 'working',
          prompt: 'hi',
          updatedAt: 2,
          stateStartedAt: 2,
          stateHistory: []
        }
      ]
    ])
    expect(
      selectHiddenSubagentTabMatchers({ ...state, agentStatusByPaneKey: nextLiveStatus })
    ).toBe(matchers)
  })
})
