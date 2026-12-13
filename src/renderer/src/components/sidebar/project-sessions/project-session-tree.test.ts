import { describe, expect, it } from 'vitest'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeTab } from '@/store/terminals/testing/terminal-tab.test-fixture'
import type {
  ActivityThreadGroup,
  AgentPaneThread
} from '@/components/activity/threads/activity-thread-types'
import type { AgentChildWorkView } from '../../../../../shared/agent-status/child-work/agent-status-child-work-view'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import {
  buildProjectSessionVirtualItems,
  extractInlineSubagentsForThread,
  projectSubagentItemKey
} from './project-session-tree'

const worktree = makeWorktree({ id: 'wt-1', repoId: 'repo-1' })

function makeEntry(overrides: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    paneKey: 'tab-1:leaf-1',
    state: 'working',
    prompt: 'Parent task',
    updatedAt: 100,
    stateStartedAt: 100,
    stateHistory: [],
    agentType: 'claude',
    ...overrides
  }
}

function makeChildWork(overrides: Partial<AgentChildWorkView> = {}): AgentChildWorkView {
  return {
    id: 'child-1',
    kind: 'agent',
    state: 'working',
    membership: 'live',
    name: 'Research helper',
    agentType: 'claude',
    observedAt: 100,
    firstObservedAt: 100,
    stoppable: true,
    invocation: { invocationId: 'inv-1', generation: 1 },
    ...overrides
  }
}

function makeThread(paneKey: string, overrides: Partial<AgentPaneThread> = {}): AgentPaneThread {
  return {
    paneKey,
    paneTitle: paneKey,
    worktree,
    repo: null,
    tab: makeTab({ id: paneKey.split(':')[0] ?? paneKey, worktreeId: worktree.id }),
    agentType: 'claude',
    currentAgentState: 'working',
    currentAgentEntry: null,
    responsePreview: '',
    latestTimestamp: 100,
    latestEvent: null,
    events: [],
    unread: false,
    ...overrides
  }
}

describe('extractInlineSubagentsForThread', () => {
  it('keeps agent children and filters out shells and monitors', () => {
    const entry = makeEntry({
      children: [
        makeChildWork({ id: 'agent-1', kind: 'agent', name: 'Codebase explorer' }),
        makeChildWork({ id: 'shell-1', kind: 'command', name: 'pnpm test' }),
        makeChildWork({ id: 'mon-1', kind: 'monitor', name: 'File watcher' })
      ]
    })
    const thread = makeThread('tab-1:leaf-1', { currentAgentEntry: entry })

    const models = extractInlineSubagentsForThread(thread)

    expect(models.map((model) => model.id)).toEqual(['agent-1'])
  })

  it('recursively filters owned nested children and supports legacy subagents', () => {
    const entry = makeEntry({
      children: [
        makeChildWork({ id: 'agent-1', kind: 'agent', name: 'Lead helper' }),
        makeChildWork({
          id: 'agent-2',
          kind: 'agent',
          name: 'Sub helper',
          parentChildWorkId: 'agent-1'
        }),
        makeChildWork({
          id: 'cmd-inside',
          kind: 'command',
          name: 'git status',
          parentChildWorkId: 'agent-1'
        })
      ]
    })
    const modern = extractInlineSubagentsForThread(
      makeThread('tab-1:leaf-1', { currentAgentEntry: entry })
    )
    expect(modern.map((model) => model.id)).toEqual(['agent-1'])
    expect(modern[0]?.owned.map((model) => model.id)).toEqual(['agent-2'])

    const legacy = extractInlineSubagentsForThread(
      makeThread('tab-2:leaf-1', {
        paneEntry: makeEntry({
          paneKey: 'tab-2:leaf-1',
          subagents: [
            {
              id: 'sub-1',
              agentType: 'claude',
              description: 'Legacy worker',
              state: 'working',
              startedAt: 10
            }
          ]
        }),
        currentAgentState: null,
        currentAgentEntry: null
      })
    )
    expect(legacy.map((model) => model.id)).toEqual(['sub-1'])
  })
})

describe('buildProjectSessionVirtualItems', () => {
  it('nests multi-level orchestration threads and inline subagents beneath their parent', () => {
    const parent = makeThread('parent', {
      currentAgentEntry: makeEntry({
        paneKey: 'parent',
        children: [
          makeChildWork({ id: 'inline-1', name: 'Inline worker' }),
          makeChildWork({
            id: 'inline-1-child',
            name: 'Nested sub-worker',
            parentChildWorkId: 'inline-1'
          })
        ]
      })
    })
    const child = makeThread('child', { latestTimestamp: 90 })
    const grandchild = makeThread('grandchild', { latestTimestamp: 80 })
    const standalone = makeThread('standalone', { latestTimestamp: 70 })
    const group: ActivityThreadGroup = {
      key: 'repo-1',
      label: 'Repo 1',
      threads: [parent, child, grandchild, standalone]
    }
    const parentPaneKeyByChild = new Map<string, string>([
      ['child', 'parent'],
      ['grandchild', 'child']
    ])

    const items = buildProjectSessionVirtualItems({
      groups: [group],
      collapsedGroupKeys: new Set(),
      parentPaneKeyByChild,
      expandedSessionKeys: new Set([
        'parent',
        'child',
        projectSubagentItemKey('parent', 'inline-1')
      ])
    })

    expect(
      items.map((item) => {
        if (item.type === 'header') {
          return `header:${item.group.key}`
        }
        if (item.type === 'subagent') {
          return `subagent:${item.model.id}@${item.depth}`
        }
        return `thread:${item.thread.paneKey}@${item.depth ?? 0}:children=${item.childCount ?? 0}`
      })
    ).toEqual([
      'header:repo-1',
      'thread:parent@0:children=2',
      'thread:child@1:children=1',
      'thread:grandchild@2:children=0',
      'subagent:inline-1@1',
      'subagent:inline-1-child@2',
      'thread:standalone@0:children=0'
    ])
  })

  it('deduplicates an inline subagent that already matches an orchestration child taskId or dispatchId', () => {
    const parent = makeThread('parent', {
      currentAgentEntry: makeEntry({
        paneKey: 'parent',
        children: [
          makeChildWork({ id: 'task-1', providerId: 'dispatch-1', name: 'Delegated' }),
          makeChildWork({ id: 'inline-only', name: 'Inline only' })
        ]
      })
    })
    const worker = makeThread('worker', {
      currentAgentEntry: makeEntry({
        paneKey: 'worker',
        orchestration: { taskId: 'task-1', dispatchId: 'dispatch-1', parentPaneKey: 'parent' }
      })
    })
    const items = buildProjectSessionVirtualItems({
      groups: [{ key: 'g', label: 'G', threads: [parent, worker] }],
      collapsedGroupKeys: new Set(),
      parentPaneKeyByChild: new Map([['worker', 'parent']]),
      expandedSessionKeys: new Set(['parent'])
    })

    const subagentIds = items
      .filter((item) => item.type === 'subagent')
      .map((item) => item.model.id)
    expect(subagentIds).toEqual(['inline-only'])
  })

  it('breaks mutual cycles deterministically without dropping threads', () => {
    const a = makeThread('a')
    const b = makeThread('b')
    const items = buildProjectSessionVirtualItems({
      groups: [{ key: 'g', label: 'G', threads: [a, b] }],
      collapsedGroupKeys: new Set(),
      parentPaneKeyByChild: new Map([
        ['a', 'b'],
        ['b', 'a']
      ]),
      expandedSessionKeys: new Set()
    })

    const emittedPaneKeys = items
      .filter((item) => item.type === 'thread')
      .map((item) => item.thread.paneKey)
    expect(new Set(emittedPaneKeys)).toEqual(new Set(['a', 'b']))
    expect(emittedPaneKeys).toHaveLength(2)
  })

  it('collapses child sessions by default, expands via expandedSessionKeys or autoExpandAll, and promotes filtered orphans', () => {
    const parent = makeThread('parent', {
      currentAgentEntry: makeEntry({
        paneKey: 'parent',
        children: [
          makeChildWork({ id: 'inline-1', name: 'Inline 1' }),
          makeChildWork({
            id: 'inline-1-child',
            name: 'Owned child',
            parentChildWorkId: 'inline-1'
          })
        ]
      })
    })
    const worker = makeThread('worker')
    const missingParentChild = makeThread('orphan-worker')
    const group: ActivityThreadGroup = {
      key: 'g',
      label: 'G',
      threads: [parent, worker, missingParentChild]
    }
    const parentMap = new Map([
      ['worker', 'parent'],
      ['orphan-worker', 'filtered-out-parent']
    ])

    const defaultCollapsed = buildProjectSessionVirtualItems({
      groups: [group],
      collapsedGroupKeys: new Set(),
      parentPaneKeyByChild: parentMap,
      expandedSessionKeys: new Set()
    })
    expect(defaultCollapsed).toMatchObject([
      { type: 'header' },
      { type: 'thread', thread: parent, childCount: 2, childrenCollapsed: true },
      { type: 'thread', thread: missingParentChild }
    ])
    const orphanItem = defaultCollapsed.find(
      (item) => item.type === 'thread' && item.thread.paneKey === 'orphan-worker'
    )
    expect(orphanItem?.type).toBe('thread')
    if (orphanItem?.type === 'thread') {
      expect(orphanItem.depth).toBeUndefined()
    }

    const expandedParentOnly = buildProjectSessionVirtualItems({
      groups: [group],
      collapsedGroupKeys: new Set(),
      parentPaneKeyByChild: parentMap,
      expandedSessionKeys: new Set(['parent'])
    })
    expect(
      expandedParentOnly.map((item) =>
        item.type === 'subagent' ? `${item.model.id}:${item.childrenCollapsed}` : item.type
      )
    ).toEqual(['header', 'thread', 'thread', 'inline-1:true', 'thread'])

    const autoExpanded = buildProjectSessionVirtualItems({
      groups: [group],
      collapsedGroupKeys: new Set(),
      parentPaneKeyByChild: parentMap,
      expandedSessionKeys: new Set(),
      autoExpandAll: true
    })
    expect(
      autoExpanded.map((item) =>
        item.type === 'subagent' ? `${item.model.id}:${item.childrenCollapsed}` : item.type
      )
    ).toEqual(['header', 'thread', 'thread', 'inline-1:false', 'inline-1-child:false', 'thread'])
  })
})
