import { describe, expect, it } from 'vitest'
import {
  chatPaneKey,
  structuredAgentSessionTabId
} from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import type { TabBarItem } from './tab-bar-item-model'
import { filterSubagentTabBarItems, isHiddenSubagentTab } from './tab-bar-subagent-filter'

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
})
