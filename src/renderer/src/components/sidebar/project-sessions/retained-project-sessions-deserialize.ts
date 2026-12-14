import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentProviderSessionMetadata } from '../../../../../shared/agent-session/lifecycle/agent-session-resume'
import { decodeAgentChildWorkViews } from '../../../../../shared/agent-status/child-work/agent-status-child-work-view-wire'
import { normalizeAgentSubagentsField } from '../../../../../shared/agent-status/contracts/agent-status-subagent-snapshot'
import type {
  AgentStatusEntry,
  AgentStatusOrchestrationContext,
  AgentType
} from '../../../../../shared/agent-status/contracts/agent-status-types'
import {
  AI_VAULT_AGENTS,
  type AiVaultAgent
} from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import {
  normalizeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import type { Worktree } from '../../../../../shared/worktree/types'
import type {
  RetainedProjectSession,
  RetainedProjectSessionResume
} from './retained-project-sessions-registry'
import {
  clampRetainedString,
  MAX_RETAINED_CHILDREN,
  MAX_RETAINED_PREVIEW_CHARS,
  MAX_RETAINED_TITLE_CHARS
} from './retained-project-sessions-codec'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isAiVaultAgent = (agent: string): agent is AiVaultAgent =>
  AI_VAULT_AGENTS.some((candidate) => candidate === agent)

const readOptionalString = (value: unknown, maxChars: number): string | undefined =>
  typeof value === 'string' && value.length > 0 ? clampRetainedString(value, maxChars) : undefined

const readFiniteNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

function parseProviderSession(raw: unknown): AgentProviderSessionMetadata | undefined {
  if (!isRecord(raw)) {
    return undefined
  }
  const key = raw.key === 'session_id' || raw.key === 'conversation_id' ? raw.key : null
  const id = typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id : null
  if (!key || !id) {
    return undefined
  }
  return {
    key,
    id,
    ...(typeof raw.transcriptPath === 'string' ? { transcriptPath: raw.transcriptPath } : {}),
    ...(typeof raw.cwd === 'string' ? { cwd: raw.cwd } : {}),
    ...(typeof raw.effort === 'string' ? { effort: raw.effort } : {}),
    ...(typeof raw.permissionMode === 'string' ? { permissionMode: raw.permissionMode } : {})
  }
}

function parseResume(raw: unknown): RetainedProjectSessionResume | null {
  if (!isRecord(raw)) {
    return null
  }
  const worktreeId =
    typeof raw.worktreeId === 'string' && raw.worktreeId.trim().length > 0 ? raw.worktreeId : null
  const executionHostId = normalizeExecutionHostId(
    typeof raw.executionHostId === 'string' ? raw.executionHostId : null
  )
  const agent: AgentType | null =
    typeof raw.agent === 'string' && raw.agent.length > 0 ? raw.agent : null
  if (!worktreeId || !executionHostId || !agent) {
    return null
  }
  if (raw.kind === 'structured-chat') {
    const sessionId =
      typeof raw.sessionId === 'string' && raw.sessionId.trim().length > 0 ? raw.sessionId : null
    return sessionId
      ? { kind: 'structured-chat', worktreeId, sessionId, agent, executionHostId }
      : null
  }
  if (raw.kind === 'cli-terminal') {
    const providerSession = parseProviderSession(raw.providerSession)
    if (!providerSession || !isAiVaultAgent(agent)) {
      return null
    }
    return {
      kind: 'cli-terminal',
      worktreeId,
      agent,
      providerSession,
      ...(typeof raw.cwd === 'string' ? { cwd: raw.cwd } : {}),
      executionHostId,
      ...(typeof raw.title === 'string'
        ? { title: clampRetainedString(raw.title, MAX_RETAINED_TITLE_CHARS) }
        : {})
    }
  }
  if (raw.kind === 'terminal-launch') {
    return {
      kind: 'terminal-launch',
      worktreeId,
      agent,
      ...(typeof raw.cwd === 'string' ? { cwd: raw.cwd } : {}),
      executionHostId,
      ...(typeof raw.title === 'string'
        ? { title: clampRetainedString(raw.title, MAX_RETAINED_TITLE_CHARS) }
        : {})
    }
  }
  return null
}

function parseOrchestration(raw: unknown): AgentStatusOrchestrationContext | undefined {
  if (!isRecord(raw) || typeof raw.taskId !== 'string' || typeof raw.dispatchId !== 'string') {
    return undefined
  }
  return {
    taskId: raw.taskId,
    dispatchId: raw.dispatchId,
    ...(typeof raw.parentPaneKey === 'string' ? { parentPaneKey: raw.parentPaneKey } : {})
  }
}

function createPlaceholderWorktree(
  worktreeId: string,
  executionHostId: ExecutionHostId,
  cwd?: string
): Worktree {
  return {
    id: worktreeId,
    repoId: getRepoIdFromWorktreeId(worktreeId) ?? '',
    hostId: executionHostId,
    path: cwd ?? '',
    head: '',
    branch: '',
    isBare: false,
    isMainWorktree: false,
    displayName: '',
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0
  }
}

function deserializePaneEntry(
  raw: unknown,
  fallbackPaneKey: string,
  fallbackAgent: AgentType,
  fallbackTimestamp: number
): AgentStatusEntry | undefined {
  if (!isRecord(raw)) {
    return undefined
  }
  const updatedAt = readFiniteNumber(raw.updatedAt) ?? fallbackTimestamp
  const stateStartedAt = readFiniteNumber(raw.stateStartedAt) ?? updatedAt
  const prompt = readOptionalString(raw.prompt, MAX_RETAINED_PREVIEW_CHARS) ?? ''
  const orchestration = parseOrchestration(raw.orchestration)
  const providerSession = parseProviderSession(raw.providerSession)
  const children = decodeAgentChildWorkViews(raw.children)?.slice(0, MAX_RETAINED_CHILDREN)
  const subagents = normalizeAgentSubagentsField(raw.subagents)?.slice(0, MAX_RETAINED_CHILDREN)
  const agentType: AgentType =
    typeof raw.agentType === 'string' && raw.agentType.length > 0 ? raw.agentType : fallbackAgent
  return {
    paneKey: typeof raw.paneKey === 'string' ? raw.paneKey : fallbackPaneKey,
    state: 'done',
    prompt,
    updatedAt,
    stateStartedAt,
    stateHistory: [],
    agentType,
    mainAgent: { state: 'done', stateStartedAt },
    ...(orchestration ? { orchestration } : {}),
    ...(providerSession ? { providerSession } : {}),
    ...(children?.length ? { children } : {}),
    ...(subagents?.length ? { subagents } : {})
  }
}

export function deserializeRetainedProjectSession(raw: unknown): RetainedProjectSession | null {
  if (!isRecord(raw)) {
    return null
  }
  const paneKey = typeof raw.paneKey === 'string' && raw.paneKey.length > 0 ? raw.paneKey : null
  const retainedAt = readFiniteNumber(raw.retainedAt)
  const latestTimestamp = readFiniteNumber(raw.latestTimestamp)
  const resume = parseResume(raw.resume)
  if (
    !paneKey ||
    retainedAt === null ||
    latestTimestamp === null ||
    !resume ||
    !isRecord(raw.tab)
  ) {
    return null
  }
  const tabId = typeof raw.tab.id === 'string' && raw.tab.id.length > 0 ? raw.tab.id : null
  const tabCreatedAt = readFiniteNumber(raw.tab.createdAt)
  if (!tabId || tabCreatedAt === null) {
    return null
  }
  const tab: TerminalTab = {
    id: tabId,
    ptyId: null,
    worktreeId: typeof raw.tab.worktreeId === 'string' ? raw.tab.worktreeId : resume.worktreeId,
    title:
      typeof raw.tab.title === 'string'
        ? clampRetainedString(raw.tab.title, MAX_RETAINED_TITLE_CHARS)
        : '',
    customTitle:
      typeof raw.tab.customTitle === 'string'
        ? clampRetainedString(raw.tab.customTitle, MAX_RETAINED_TITLE_CHARS)
        : null,
    ...(typeof raw.tab.generatedTitle === 'string'
      ? { generatedTitle: clampRetainedString(raw.tab.generatedTitle, MAX_RETAINED_TITLE_CHARS) }
      : {}),
    color: typeof raw.tab.color === 'string' ? raw.tab.color : null,
    ...(raw.tab.isPinned === true ? { isPinned: true } : {}),
    sortOrder: readFiniteNumber(raw.tab.sortOrder) ?? 0,
    createdAt: tabCreatedAt,
    ...(typeof raw.tab.launchAgent === 'string' && isTuiAgent(raw.tab.launchAgent)
      ? { launchAgent: raw.tab.launchAgent }
      : {})
  }
  const agentType: AgentType =
    typeof raw.agentType === 'string' && raw.agentType.length > 0 ? raw.agentType : resume.agent
  const paneEntry = deserializePaneEntry(raw.paneEntry, paneKey, agentType, latestTimestamp)
  const parentPaneKey = readOptionalString(raw.parentPaneKey, MAX_RETAINED_TITLE_CHARS)
  const cwd = 'cwd' in resume ? resume.cwd : undefined
  return {
    paneKey,
    ...(parentPaneKey ? { parentPaneKey } : {}),
    retainedAt,
    resume,
    thread: {
      paneKey,
      paneTitle:
        typeof raw.paneTitle === 'string'
          ? clampRetainedString(raw.paneTitle, MAX_RETAINED_TITLE_CHARS)
          : tab.title,
      worktree: createPlaceholderWorktree(resume.worktreeId, resume.executionHostId, cwd),
      repo: null,
      tab,
      agentType,
      currentAgentState: null,
      currentAgentEntry: null,
      ...(paneEntry ? { paneEntry } : {}),
      responsePreview:
        typeof raw.responsePreview === 'string'
          ? clampRetainedString(raw.responsePreview, MAX_RETAINED_PREVIEW_CHARS)
          : '',
      latestTimestamp,
      latestEvent: null,
      events: [],
      ...(raw.isUnreportedSession === true ? { isUnreportedSession: true as const } : {}),
      isRetainedClosedSession: true,
      unread: false
    }
  }
}
