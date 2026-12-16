// A bot chat's workers as the host records them, merged into the bot's Activity rows.
import {
  sessionWorkerAgentState,
  sessionWorkerIsRunning,
  type OrchestrationSessionWorker
} from '../orchestration-session-workers'
import type { Automation } from '../automations/automation-definition'
import type { AgentDotState } from '../agent-dot-state'
import { agentRowDotState } from '../agent-row-dot-state'
import { chatPaneKey } from '../agent-session/view/chat-pane-address'
import type {
  BotActivityInput,
  BotActivityOrigin,
  BotActivityStatus,
  BotSessionTab,
  BotWorkerObservation,
  BotWorkerRow,
  BotWorkerTool
} from './bot-activity-model'

/** A row's title is a line, never a whole prompt. */
export const BOT_ACTIVITY_TITLE_MAX = 200

/** What a worker waiting on a permission asks to run, only when its status says. */
export function botWorkerTool(
  entry: BotActivityStatus | null,
  dot: AgentDotState
): { tool?: BotWorkerTool } {
  return dot === 'permission' && entry?.toolName
    ? { tool: { name: entry.toolName, input: entry.toolInput ?? null } }
    : {}
}

export function clipActivityTitle(title: string): string {
  return title.length > BOT_ACTIVITY_TITLE_MAX
    ? `${title.slice(0, BOT_ACTIVITY_TITLE_MAX - 1)}…`
    : title
}

/** For clients without Crew's rules (the phone, the bot roll-up); the desktop draws the record itself.
 *  An open `ask` or gate is its coordinator's to answer, so it never reads as needing the owner. */
function recordedWorkerDot(worker: OrchestrationSessionWorker): AgentDotState {
  switch (worker.state) {
    case 'completed':
      return 'done'
    case 'failed':
      return 'failed'
    case 'stopped':
      return 'interrupted'
    case 'unverifiable':
      return 'unverifiable'
    case 'working':
      return agentRowDotState(sessionWorkerAgentState(worker))
  }
}

export function recordedWorkerRow(
  worker: OrchestrationSessionWorker,
  origin: BotActivityOrigin,
  paneKey: string | null
): BotWorkerRow {
  return {
    kind: 'worker',
    key: `worker:${worker.dispatchId}`,
    dispatchId: worker.dispatchId,
    title: clipActivityTitle(worker.title),
    dot: recordedWorkerDot(worker),
    origin,
    paneKey: paneKey ?? worker.paneKey,
    workspaceId: worker.worktreeId,
    at: worker.startedAt,
    worker
  }
}

export function activityWorkerRow(
  worker: BotWorkerObservation,
  origin: BotActivityOrigin,
  recorded: OrchestrationSessionWorker | null
): BotWorkerRow {
  const { orchestration, entry } = worker
  if (recorded) {
    const row = recordedWorkerRow(recorded, origin, worker.paneKey)
    return { ...row, ...botWorkerTool(entry, row.dot) }
  }
  const dot: AgentDotState =
    orchestration.dispatchStatus === 'completed'
      ? 'done'
      : orchestration.dispatchStatus === 'failed' ||
          orchestration.dispatchStatus === 'circuit_broken'
        ? 'failed'
        : entry
          ? agentRowDotState(entry.state, entry.workingMode)
          : 'working'
  return {
    kind: 'worker',
    key: `worker:${orchestration.dispatchId}`,
    dispatchId: orchestration.dispatchId,
    title: clipActivityTitle(
      orchestration.taskTitle || orchestration.displayName || entry?.prompt || ''
    ),
    dot,
    origin,
    paneKey: worker.paneKey,
    workspaceId: worker.worktreeId,
    at: entry?.stateStartedAt ?? 0,
    worker: null,
    ...botWorkerTool(entry, dot)
  }
}

/** An open worker keeps its row up top, idle or not; anything settled is history. */
export function workerRowIsRunning(row: BotWorkerRow): boolean {
  return row.worker
    ? sessionWorkerIsRunning(row.worker)
    : row.dot !== 'done' && row.dot !== 'failed'
}

/** The bot's recorded workers by dispatch, each credited to what started the chat or pane that created it. */
export function recordedWorkersByDispatch(
  input: Pick<BotActivityInput, 'sessions' | 'runs' | 'links' | 'recordedWorkers'>,
  originByPaneKey: ReadonlyMap<string, BotActivityOrigin>
): Map<string, { worker: OrchestrationSessionWorker; origin: BotActivityOrigin }> {
  const recorded = new Map<
    string,
    { worker: OrchestrationSessionWorker; origin: BotActivityOrigin }
  >()
  if (!input.recordedWorkers?.length) {
    return recorded
  }
  // Thread and run chats have no tab, so each is found by its status row's key or its link.
  const originBySessionId = new Map<string, BotActivityOrigin>()
  for (const session of input.sessions) {
    const origin = originByPaneKey.get(session.paneKey)
    if (origin) {
      originBySessionId.set(session.sessionId, origin)
    }
  }
  for (const run of input.runs) {
    if (run.chatSessionId) {
      const origin = originByPaneKey.get(chatPaneKey(run.chatSessionId))
      if (origin) {
        originBySessionId.set(run.chatSessionId, origin)
      }
    }
  }
  for (const link of input.links) {
    if (link.sessionId) {
      originBySessionId.set(link.sessionId, { kind: 'thread', source: link.source })
    }
  }
  for (const { worker, creatorSessionId, creatorPaneKey } of input.recordedWorkers) {
    // A terminal run's or thread's worker names its creator by pane; a chat's, by session.
    const origin =
      (creatorSessionId ? originBySessionId.get(creatorSessionId) : undefined) ??
      (creatorPaneKey ? originByPaneKey.get(creatorPaneKey) : undefined)
    if (origin) {
      recorded.set(worker.dispatchId, { worker, origin })
    }
  }
  return recorded
}

export function createWorkerOriginResolver(
  workers: readonly BotWorkerObservation[],
  originByPaneKey: ReadonlyMap<string, BotActivityOrigin>
): (worker: BotWorkerObservation) => BotActivityOrigin | null {
  let parentByPaneKey: Map<string, string | undefined> | undefined
  const inherited = new Map<string, BotActivityOrigin | null>()
  /** A worker a worker started belongs to whatever started the first one. */
  return (worker) => {
    let paneKey = worker.orchestration.parentPaneKey
    let path: string[] | undefined
    while (paneKey) {
      const origin = originByPaneKey.get(paneKey) ?? inherited.get(paneKey)
      if (origin !== undefined) {
        if (origin && path) {
          for (const ancestor of path) {
            inherited.set(ancestor, origin)
          }
        }
        return origin
      }
      parentByPaneKey ??= new Map(
        workers.map((parent) => [parent.paneKey, parent.orchestration.parentPaneKey])
      )
      inherited.set(paneKey, null)
      path ??= []
      path.push(paneKey)
      paneKey = parentByPaneKey.get(paneKey)
    }
    return null
  }
}

export function sessionOrigin(
  input: BotActivityInput,
  session: BotSessionTab,
  automationBySessionId: ReadonlyMap<string, Automation>
): BotActivityOrigin {
  if (session.sessionId === input.bot.chatSessionId) {
    return { kind: 'chat' }
  }
  const automation = automationBySessionId.get(session.sessionId)
  return automation
    ? { kind: 'automation', name: automation.name }
    : { kind: 'session', label: session.label }
}
