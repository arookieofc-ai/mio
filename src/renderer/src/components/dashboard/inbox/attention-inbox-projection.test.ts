import { expect, it } from 'vitest'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { DashboardCard } from '../../../../../shared/agent-status/presentation/dashboard-snapshot'
import type { AgentPaneThread } from '../../activity/threads/activity-thread-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import {
  buildAttentionInboxItems,
  buildAwaySummaryGroups,
  filterAttentionInboxItems
} from './attention-inbox-projection'
import { readAwaySeenAt, writeAwaySeenAt } from './attention-inbox-seen-cursor'

const baseCard: DashboardCard = {
  paneKey: 'tab:leaf',
  ptyId: 'pty-1',
  agentType: 'codex',
  bucket: 'attention',
  dotState: 'waiting',
  task: 'Fix the parser',
  repoId: 'repo-1',
  worktreeId: 'worktree-1',
  tabId: 'tab',
  leafId: 'leaf',
  repoName: 'orca',
  worktreeName: 'parser-fix',
  startedAt: 1_000,
  finishedAt: null,
  stateChangedAt: 5_000,
  unseen: true
}

function card(overrides: Partial<DashboardCard>): DashboardCard {
  return { ...baseCard, ...overrides }
}

function thread(overrides: Partial<AgentPaneThread>): AgentPaneThread {
  const worktree = {
    id: 'worktree-1',
    repoId: 'repo-1',
    hostId: 'local',
    displayName: 'parser-fix',
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    path: '/tmp/parser-fix',
    head: 'abc123',
    branch: 'feat/parser',
    isBare: false,
    isMainWorktree: false
  } satisfies Worktree
  return {
    paneKey: 'tab:leaf',
    paneTitle: 'Fix the parser',
    worktree,
    repo: {
      id: 'repo-1',
      path: '/tmp/parser-fix',
      displayName: 'orca',
      badgeColor: '#000000',
      addedAt: 1,
      kind: 'git',
      executionHostId: 'local'
    },
    tab: {
      id: 'tab',
      ptyId: 'pty-1',
      worktreeId: 'worktree-1',
      title: 'codex',
      customTitle: null,
      color: null,
      sortOrder: 0,
      createdAt: 1
    },
    agentType: 'codex',
    currentAgentState: null,
    currentAgentEntry: null,
    responsePreview: 'Waiting on your answer',
    latestTimestamp: 5_000,
    latestEvent: null,
    events: [],
    unread: true,
    ...overrides
  }
}

it('deduplicates panes by execution host and pane key, keeping the newest row', () => {
  const items = buildAttentionInboxItems([
    card({ paneKey: 'tab:leaf', executionHostId: 'local', stateChangedAt: 2_000 }),
    card({ paneKey: 'tab:leaf', executionHostId: 'ssh:box-a', stateChangedAt: 4_000 }),
    card({ paneKey: 'tab:leaf', executionHostId: 'ssh:box-a', stateChangedAt: 9_000 })
  ])
  expect(items).toHaveLength(2)
  const remote = items.find((item) => item.executionHostId === 'ssh:box-a')
  expect(remote?.timestamp).toBe(9_000)
  expect(new Set(items.map((item) => item.id)).size).toBe(items.length)
})

it('groups failures and completions behind the seen cursor while needs-you rows persist', () => {
  const items = buildAttentionInboxItems([
    card({ paneKey: 'a', executionHostId: 'local', bucket: 'attention', stateChangedAt: 1_000 }),
    card({
      paneKey: 'b',
      executionHostId: 'local',
      bucket: 'done',
      dotState: 'done',
      verdict: 'failed',
      stateChangedAt: 2_000,
      unseen: false
    }),
    card({
      paneKey: 'c',
      executionHostId: 'local',
      bucket: 'done',
      dotState: 'done',
      stateChangedAt: 3_000,
      unseen: false
    })
  ])

  const beforeCursor = buildAwaySummaryGroups(items, null)
  expect(beforeCursor.needsYou.map((item) => item.paneKey)).toEqual(['a'])
  expect(beforeCursor.failed).toHaveLength(0)
  expect(beforeCursor.done).toHaveLength(0)

  const afterCursor = buildAwaySummaryGroups(items, 1_500)
  expect(afterCursor.needsYou.map((item) => item.paneKey)).toEqual(['a'])
  expect(afterCursor.failed.map((item) => item.paneKey)).toEqual(['b'])
  expect(afterCursor.done.map((item) => item.paneKey)).toEqual(['c'])

  const afterEverything = buildAwaySummaryGroups(items, 10_000)
  expect(afterEverything.needsYou).toHaveLength(1)
  expect(afterEverything.failed).toHaveLength(0)
  expect(afterEverything.done).toHaveLength(0)
})

it('keeps SSH hosts and folder workspaces in the projection', () => {
  const [item] = buildAttentionInboxItems([
    card({
      paneKey: 'remote:leaf',
      executionHostId: 'ssh:box-a',
      hostKind: 'ssh',
      hostLabel: 'Build box',
      workspaceKind: 'folder'
    })
  ])
  expect(item.hostKind).toBe('ssh')
  expect(item.hostLabel).toBe('Build box')
  expect(item.executionHostId).toBe('ssh:box-a')
  expect(item.workspaceKind).toBe('folder')
})

it('projects activity threads onto the same composite identity', () => {
  const items = buildAttentionInboxItems(
    [],
    [thread({ paneKey: 'tab:leaf', worktree: { ...thread({}).worktree, hostId: 'ssh:box-b' } })],
    'local'
  )
  expect(items).toHaveLength(1)
  expect(items[0].executionHostId).toBe('ssh:box-b')
  expect(items[0].hostKind).toBe('ssh')
  expect(items[0].status).toBe('done')
})

it('merges Dashboard and Activity views onto one Dispatch workstream event', () => {
  const orchestration: AgentStatusOrchestrationContext = {
    taskId: 'task-1',
    dispatchId: 'dispatch-1',
    dispatchStatus: 'completed' as const,
    orchestrationRunId: 'run-1',
    attention: { categories: ['root_completion'], requiresAction: false }
  }
  const items = buildAttentionInboxItems(
    [
      card({
        paneKey: 'tab:worker',
        executionHostId: 'local',
        stateChangedAt: 8_000,
        bucket: 'done',
        dotState: 'done',
        orchestration
      })
    ],
    [
      thread({
        paneKey: 'tab:worker',
        latestTimestamp: 8_000,
        currentAgentEntry: {
          paneKey: 'tab:worker',
          state: 'done',
          orchestration,
          prompt: '',
          updatedAt: 8_000,
          stateStartedAt: 8_000,
          stateHistory: []
        }
      })
    ]
  )

  expect(items).toHaveLength(1)
  expect(items[0]?.attentionEvent).toMatchObject({
    source: 'orchestration',
    dispatchId: 'dispatch-1',
    workstreamId: 'run:run-1'
  })
})

it('filters by status and free-text search', () => {
  const items = buildAttentionInboxItems([
    card({ paneKey: 'a', executionHostId: 'local', task: 'Fix parser', bucket: 'attention' }),
    card({
      paneKey: 'b',
      executionHostId: 'local',
      task: 'Ship docs',
      worktreeName: 'docs-release',
      bucket: 'working'
    })
  ])
  expect(filterAttentionInboxItems(items, 'parser', 'all').map((item) => item.paneKey)).toEqual([
    'a'
  ])
  expect(filterAttentionInboxItems(items, '', 'working').map((item) => item.paneKey)).toEqual(['b'])
  expect(filterAttentionInboxItems(items, 'parser', 'working')).toHaveLength(0)
})

it('persists the away cursor per surface and ignores unusable storage', () => {
  const storage = new Map<string, string>()
  const fake: Storage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => void storage.set(key, value),
    removeItem: (key) => void storage.delete(key),
    clear: () => storage.clear(),
    key: () => null,
    get length() {
      return storage.size
    }
  }
  writeAwaySeenAt('dashboard', 1_700_000, fake)
  writeAwaySeenAt('activity', 1_900_000, fake)
  expect(readAwaySeenAt('dashboard', fake)).toBe(1_700_000)
  expect(readAwaySeenAt('activity', fake)).toBe(1_900_000)
  expect(readAwaySeenAt('dashboard', null)).toBeNull()
})
