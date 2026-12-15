import { describe, expect, it } from 'vitest'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { countSidebarActivityBadge } from '../sidebar/sidebar-activity-badge'
import type { AgentPaneThread } from './activity-thread-types'
import {
  classifyChildAgents,
  collectChildAgentPaneKeys,
  type ChildAgentClassifiableThread
} from './activity-thread-child-agent'

function orchestration(taskId: string, parentPaneKey?: string): AgentStatusOrchestrationContext {
  return {
    taskId,
    dispatchId: `dispatch-${taskId}`,
    ...(parentPaneKey ? { parentPaneKey } : {})
  }
}

function thread(
  paneKey: string,
  entryOrchestration?: AgentStatusOrchestrationContext
): ChildAgentClassifiableThread {
  return {
    paneKey,
    currentAgentState: null,
    currentAgentEntry: null,
    latestEvent: null,
    events: [],
    ...(entryOrchestration
      ? { paneEntry: { terminalHandle: undefined, orchestration: entryOrchestration } }
      : {})
  }
}

const PARENT = 'structured-agent-session-parent:leaf-parent'
const CHILD = 'structured-agent-session-child:leaf-child'
const MISSING = 'structured-agent-session-missing:leaf-missing'

describe('classifyChildAgents restored lineage', () => {
  it('nests an entry-less restored worker under its parent from durable runtime context', () => {
    const runtime: Record<string, AgentStatusOrchestrationContext> = {
      [CHILD]: orchestration('task-1', PARENT)
    }
    const classification = classifyChildAgents([thread(PARENT), thread(CHILD)], runtime)
    expect(classification.parentPaneKeyByChild.get(CHILD)).toBe(PARENT)
    expect(classification.hidden.has(CHILD)).toBe(true)
  })

  it('leaves a restored worker top-level when its parent session is not shown', () => {
    const runtime: Record<string, AgentStatusOrchestrationContext> = {
      [CHILD]: orchestration('task-1', MISSING)
    }
    const classification = classifyChildAgents([thread(CHILD)], runtime)
    expect(classification.parentPaneKeyByChild.size).toBe(0)
    expect(classification.hidden.size).toBe(0)
  })

  it('prefers the thread entry lineage over a stale runtime context', () => {
    const runtime: Record<string, AgentStatusOrchestrationContext> = {
      [CHILD]: orchestration('task-1', MISSING)
    }
    const threads = [thread(PARENT), thread(CHILD, orchestration('task-2', PARENT))]
    const classification = classifyChildAgents(threads, runtime)
    expect(classification.parentPaneKeyByChild.get(CHILD)).toBe(PARENT)
  })

  it('keeps workers flat when the runtime context carries no parent', () => {
    const runtime: Record<string, AgentStatusOrchestrationContext> = {
      [CHILD]: orchestration('task-1')
    }
    const classification = classifyChildAgents([thread(PARENT), thread(CHILD)], runtime)
    expect(classification.parentPaneKeyByChild.size).toBe(0)
  })
})

function liveThread(
  paneKey: string,
  state: NonNullable<AgentPaneThread['currentAgentState']>,
  options?: {
    terminalHandle?: string
    orchestration?: AgentStatusOrchestrationContext
  }
): AgentPaneThread {
  const entry = {
    state: state === 'monitoring' || state === 'unverifiable' ? 'working' : state,
    ...(state === 'monitoring' ? { workingMode: 'monitoring' as const } : {}),
    prompt: '',
    updatedAt: 1,
    stateStartedAt: 1,
    paneKey,
    stateHistory: [],
    ...(options?.terminalHandle ? { terminalHandle: options.terminalHandle } : {}),
    ...(options?.orchestration ? { orchestration: options.orchestration } : {})
  }
  return {
    paneKey,
    paneTitle: paneKey,
    worktree: {
      id: 'wt-1',
      repoId: 'repo-1',
      path: '/repo',
      head: 'abc',
      branch: 'main',
      isBare: false,
      isMainWorktree: true,
      displayName: 'main',
      comment: '',
      linkedIssue: null,
      linkedLinearIssue: null,
      linkedPR: null,
      isArchived: false,
      isUnread: false,
      isPinned: false,
      sortOrder: 0,
      lastActivityAt: 1
    },
    repo: null,
    tab: {
      id: 'tab-1',
      ptyId: 'pty-1',
      worktreeId: 'wt-1',
      title: paneKey,
      customTitle: null,
      color: null,
      sortOrder: 0,
      createdAt: 1
    },
    agentType: 'claude',
    currentAgentState: state,
    currentAgentEntry: entry,
    paneEntry: entry,
    responsePreview: '',
    latestTimestamp: 1,
    latestEvent: null,
    events: [],
    unread: false
  }
}

describe('collectChildAgentPaneKeys and countSidebarActivityBadge', () => {
  it('excludes live child agents from badge counts even when their parent is absent', () => {
    const rootWorking = liveThread(PARENT, 'working', {
      terminalHandle: 'term-coordinator',
      orchestration: {
        taskId: 'self-task',
        dispatchId: 'self-dispatch',
        coordinatorHandle: 'term-coordinator'
      }
    })
    const rootWaiting = liveThread('structured-agent-session-root2:leaf-root2', 'waiting')
    const orphanChildByPaneKey = liveThread(CHILD, 'working', {
      orchestration: orchestration('task-1', MISSING)
    })
    const childByParentHandle = liveThread('tab-2:leaf-2', 'blocked', {
      terminalHandle: 'term-worker-1',
      orchestration: {
        taskId: 'task-2',
        dispatchId: 'dispatch-2',
        parentTerminalHandle: 'term-gone-parent'
      }
    })
    const childByCoordinatorHandle = liveThread('tab-3:leaf-3', 'waiting', {
      terminalHandle: 'term-worker-2',
      orchestration: {
        taskId: 'task-3',
        dispatchId: 'dispatch-3',
        coordinatorHandle: 'term-coordinator'
      }
    })
    const childByRuntimeContext = liveThread('structured-agent-session-w3:leaf-w3', 'monitoring')
    const childByDurableParent = liveThread('structured-agent-session-w4:leaf-w4', 'working')

    const threads = [
      rootWorking,
      rootWaiting,
      orphanChildByPaneKey,
      childByParentHandle,
      childByCoordinatorHandle,
      childByRuntimeContext,
      childByDurableParent
    ]
    const childPaneKeys = collectChildAgentPaneKeys(
      threads,
      {
        [childByRuntimeContext.paneKey]: orchestration('task-4', MISSING)
      },
      new Map([[childByDurableParent.paneKey, MISSING]])
    )

    expect(childPaneKeys.has(rootWorking.paneKey)).toBe(false)
    expect(childPaneKeys.has(rootWaiting.paneKey)).toBe(false)
    expect(childPaneKeys.has(orphanChildByPaneKey.paneKey)).toBe(true)
    expect(childPaneKeys.has(childByParentHandle.paneKey)).toBe(true)
    expect(childPaneKeys.has(childByCoordinatorHandle.paneKey)).toBe(true)
    expect(childPaneKeys.has(childByRuntimeContext.paneKey)).toBe(true)
    expect(childPaneKeys.has(childByDurableParent.paneKey)).toBe(true)

    expect(countSidebarActivityBadge(threads, childPaneKeys)).toEqual({
      attention: 1,
      working: 1
    })
  })
})
