import React, { useMemo, useRef, useState } from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { ActivityThreadListPane } from '@/components/activity/thread-list/activity-thread-list-pane'
import type {
  ActivityThreadGroup,
  AgentPaneThread
} from '@/components/activity/threads/activity-thread-types'
import { ProjectSessionHeader } from './ProjectSessionHeader'
import type { ProjectSessionGroup } from './project-session-groups'
import type { AgentChildWorkView } from '../../../../../shared/agent-status/child-work/agent-status-child-work-view'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import type { Worktree } from '../../../../../shared/worktree/types'

const repo: Repo = {
  id: 'repo-fixture',
  path: '/projects/mio',
  displayName: 'mio',
  badgeColor: 'var(--muted-foreground)',
  addedAt: 0
}

const worktree: Worktree = {
  id: 'repo-fixture::/projects/mio',
  repoId: repo.id,
  path: '/projects/mio',
  head: 'abc123',
  branch: 'main',
  isBare: false,
  isMainWorktree: true,
  displayName: 'main',
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  linkedGitLabMR: null,
  linkedGitLabIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 0
}

function fixtureTab(id: string, title: string): TerminalTab {
  return {
    id,
    ptyId: null,
    worktreeId: worktree.id,
    title,
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: 0
  }
}

function fixtureChildWork(overrides: Partial<AgentChildWorkView>): AgentChildWorkView {
  return {
    id: 'child',
    kind: 'agent',
    state: 'working',
    membership: 'live',
    name: 'Subagent',
    agentType: 'claude',
    observedAt: 100,
    firstObservedAt: 100,
    stoppable: true,
    invocation: { invocationId: 'inv-1', generation: 1 },
    ...overrides
  }
}

function fixtureEntry(overrides: Partial<AgentStatusEntry>): AgentStatusEntry {
  return {
    paneKey: 'parent:leaf',
    state: 'working',
    prompt: 'Implement sidebar session tree',
    updatedAt: 500,
    stateStartedAt: 100,
    stateHistory: [],
    agentType: 'claude',
    ...overrides
  }
}

function makeFixtureThreads(): {
  projectGroup: ProjectSessionGroup
  parentPaneKeyByChild: ReadonlyMap<string, string>
} {
  const parentThread: AgentPaneThread = {
    paneKey: 'parent:leaf',
    paneTitle: 'Implement session retention',
    worktree,
    repo,
    tab: fixtureTab('parent', 'Claude'),
    agentType: 'claude',
    currentAgentState: 'working',
    currentAgentEntry: fixtureEntry({
      paneKey: 'parent:leaf',
      children: [
        fixtureChildWork({
          id: 'inline-explorer',
          name: 'Codebase Explorer',
          state: 'working'
        }),
        fixtureChildWork({
          id: 'inline-verifier',
          parentChildWorkId: 'inline-explorer',
          name: 'Nested Typecheck Worker',
          state: 'done',
          membership: 'settled',
          outcome: 'succeeded',
          stoppable: false
        })
      ]
    }),
    responsePreview: 'Updating project session tree.',
    latestTimestamp: 500,
    latestEvent: null,
    events: [],
    unread: false
  }

  const orchestrationChildThread: AgentPaneThread = {
    paneKey: 'child:leaf',
    paneTitle: 'Fixture Snapshot Reviewer',
    worktree,
    repo,
    tab: fixtureTab('child', 'Codex'),
    agentType: 'codex',
    currentAgentState: 'waiting',
    currentAgentEntry: fixtureEntry({
      paneKey: 'child:leaf',
      state: 'waiting',
      agentType: 'codex',
      orchestration: {
        taskId: 'review-task',
        dispatchId: 'dispatch-review',
        parentPaneKey: 'parent:leaf'
      }
    }),
    responsePreview: 'Waiting on confirmation.',
    latestTimestamp: 450,
    latestEvent: null,
    events: [],
    unread: true
  }

  const retainedClosedThread: AgentPaneThread = {
    paneKey: 'agent-session:closed-1',
    paneTitle: 'Previous migration investigation',
    worktree,
    repo,
    tab: fixtureTab('closed-1', 'Closed session'),
    agentType: 'codex',
    currentAgentState: null,
    currentAgentEntry: null,
    paneEntry: fixtureEntry({
      paneKey: 'agent-session:closed-1',
      state: 'done',
      agentType: 'codex'
    }),
    responsePreview: 'Completed check.',
    latestTimestamp: 350,
    latestEvent: null,
    events: [],
    isRetainedClosedSession: true,
    unread: false
  }

  const standaloneThread: AgentPaneThread = {
    paneKey: 'standalone:leaf',
    paneTitle: 'Fix statusbar padding',
    worktree,
    repo,
    tab: fixtureTab('standalone', 'Claude'),
    agentType: 'claude',
    currentAgentState: null,
    currentAgentEntry: null,
    paneEntry: fixtureEntry({ paneKey: 'standalone:leaf', state: 'done' }),
    responsePreview: 'Done.',
    latestTimestamp: 200,
    latestEvent: null,
    events: [],
    unread: false
  }

  const projectGroup: ProjectSessionGroup = {
    key: 'repo-fixture',
    label: 'mio',
    path: '/projects/mio',
    threads: [parentThread, orchestrationChildThread, retainedClosedThread, standaloneThread]
  }
  const parentPaneKeyByChild = new Map<string, string>([['child:leaf', 'parent:leaf']])
  return { projectGroup, parentPaneKeyByChild }
}

const noop = () => {}

function ProjectSessionsTreePreview(): React.JSX.Element {
  const filterInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedPaneKey, setSelectedPaneKey] = useState<string | null>('parent:leaf')
  const { projectGroup, parentPaneKeyByChild } = useMemo(() => makeFixtureThreads(), [])
  const groups = useMemo<ActivityThreadGroup[]>(() => [projectGroup], [projectGroup])

  return (
    <div className="flex h-[340px] w-[260px] flex-col bg-worktree-sidebar text-foreground">
      <ActivityThreadListPane
        activityFilterInputRef={filterInputRef}
        query=""
        onQueryChange={noop}
        groupBy="none"
        onGroupByChange={noop}
        readFilter="all"
        onReadFilterChange={noop}
        compactMode
        onCompactModeChange={noop}
        hasUnreadThreads={false}
        visibleThreadGroups={groups}
        visibleThreadCount={projectGroup.threads.length}
        selectedPaneKey={selectedPaneKey}
        onSelectThread={(thread) => setSelectedPaneKey(thread.paneKey)}
        onJumpToWorkspace={noop}
        onMarkThreadRead={noop}
        onMarkThreadUnread={noop}
        onMarkThreadsRead={noop}
        onMarkThreadsUnread={noop}
        canJumpToWorkspace={() => false}
        showFilterControls={false}
        showOptionsMenu={false}
        showInlineActions={false}
        renderGroupHeader={(_group, collapsed, onToggle) => (
          <ProjectSessionHeader group={projectGroup} collapsed={collapsed} onToggle={onToggle} />
        )}
        parentPaneKeyByChild={parentPaneKeyByChild}
        onSelectSubagent={noop}
      />
    </div>
  )
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

export const expandedTree = defineFixture({
  width: 260,
  render: () => <ProjectSessionsTreePreview />,
  interact: async (frame) => {
    await settle()
    const parentToggle = frame.querySelector<HTMLButtonElement>('[data-session-children-toggle]')
    parentToggle?.click()
    await settle()
    const inlineToggle = frame.querySelector<HTMLButtonElement>(
      '[data-project-subagent-row] [data-session-children-toggle]'
    )
    inlineToggle?.click()
    await settle()
  }
})

export const collapsedParent = defineFixture({
  width: 260,
  render: () => <ProjectSessionsTreePreview />
})
