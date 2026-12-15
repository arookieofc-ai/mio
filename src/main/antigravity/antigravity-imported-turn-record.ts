// Synthesizes per-turn lifecycle records and turn scopes for imported Antigravity transcript turns.

import type { AgentJournalItemIdentity } from '../../shared/agent-session/journal/agent-session-journal-identity'
import { agentJournalItemKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalTurnItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalTurnBody } from '../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import type { JournalReplacementItem } from '../native-chat/agent-session-journal/context-epochs/journal-epoch-replacement'
import { createNewestItemWindow } from '../native-chat/agent-session-journal/history-import/journal-newest-item-window'
import { providerTimelineKeyPart } from '../native-chat/agent-session-timeline/provider-timeline-identity'

export type AntigravityLegacyIdentity = Extract<AgentJournalItemIdentity, { provider: 'legacy' }>

export function antigravityImportedTurnIdentity(
  providerSessionId: string,
  userRecordId: string
): AntigravityLegacyIdentity {
  return {
    provider: 'legacy',
    agent: 'antigravity',
    sessionId: providerSessionId,
    recordId: `turn:${userRecordId}`
  }
}

function clampCompletedAt(
  startedAt: number | undefined,
  completedAt: number | undefined
): number | undefined {
  if (completedAt === undefined) {
    return startedAt
  }
  return startedAt !== undefined ? Math.max(completedAt, startedAt) : completedAt
}

export function antigravityImportedTurnBody(input: {
  providerSessionId: string
  userRecordId: string
  userItemId: string
  startedAt?: number
  completedAt?: number
}): AgentJournalTurnItem {
  const completedAt = clampCompletedAt(input.startedAt, input.completedAt)
  return agentJournalTurnBody({
    turnId: `p:${providerTimelineKeyPart(input.providerSessionId)}:imported:${input.userRecordId}`,
    state: 'completed',
    userItemId: input.userItemId,
    ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
    ...(completedAt !== undefined ? { completedAt } : {})
  })
}

type StreamingTurn = {
  userRecordId: string
  userItemId: string
  startedAt: number | undefined
  turnItemId: string | null
}

/** Streams CLI-adopted Antigravity steps directly into one bounded newest-item window with turn records. */
export function createAntigravityImportCollector(providerSessionId: string, retainedBytes: number) {
  const window = createNewestItemWindow(retainedBytes)
  let currentTurn: StreamingTurn | null = null
  let sawSystemMessage = false

  return {
    recordSystemMessage(): void {
      sawSystemMessage = true
    },
    recordItem(item: JournalReplacementItem): void {
      if (item.body.kind === 'message' && item.body.role === 'user') {
        sawSystemMessage = false
        currentTurn =
          item.identity.provider === 'legacy'
            ? {
                userRecordId: item.identity.recordId,
                userItemId: agentJournalItemKey(item.identity),
                startedAt: item.observedAt,
                turnItemId: null
              }
            : null
        window.push({ ...item, turnScope: AGENT_JOURNAL_THREAD_SCOPE })
        return
      }
      if (!currentTurn || sawSystemMessage) {
        window.push({ ...item, turnScope: AGENT_JOURNAL_THREAD_SCOPE })
        return
      }
      if (currentTurn.turnItemId === null) {
        const turnIdentity = antigravityImportedTurnIdentity(
          providerSessionId,
          currentTurn.userRecordId
        )
        const turnItemId = agentJournalItemKey(turnIdentity)
        currentTurn.turnItemId = turnItemId
        const completedAt = item.observedAt ?? currentTurn.startedAt
        window.push({
          identity: turnIdentity,
          body: antigravityImportedTurnBody({
            providerSessionId,
            userRecordId: currentTurn.userRecordId,
            userItemId: currentTurn.userItemId,
            ...(currentTurn.startedAt !== undefined ? { startedAt: currentTurn.startedAt } : {}),
            ...(completedAt !== undefined ? { completedAt } : {})
          }),
          ownerFence: 0,
          turnScope: AGENT_JOURNAL_THREAD_SCOPE,
          ...(currentTurn.startedAt !== undefined ? { observedAt: currentTurn.startedAt } : {})
        })
      }
      window.push({ ...item, turnScope: { kind: 'turn', turnItemId: currentTurn.turnItemId } })
    },
    items(): JournalReplacementItem[] {
      const seenUserIds = new Set<string>()
      const keptTurnIndex = new Map<string, number>()
      const turnLastObservedAt = new Map<string, number>()
      const output: JournalReplacementItem[] = []
      for (const item of window.items()) {
        if (item.body.kind === 'message' && item.body.role === 'user') {
          seenUserIds.add(agentJournalItemKey(item.identity))
          output.push(item)
          continue
        }
        if (item.body.kind === 'turn') {
          if (item.body.userItemId && seenUserIds.has(item.body.userItemId)) {
            keptTurnIndex.set(agentJournalItemKey(item.identity), output.length)
            output.push(item)
          }
          continue
        }
        if (item.turnScope?.kind === 'turn') {
          const turnItemId = item.turnScope.turnItemId
          if (!keptTurnIndex.has(turnItemId)) {
            output.push({ ...item, turnScope: AGENT_JOURNAL_THREAD_SCOPE })
            continue
          }
          if (item.observedAt !== undefined) {
            turnLastObservedAt.set(turnItemId, item.observedAt)
          }
        }
        output.push(item)
      }
      for (const [turnItemId, lastObservedAt] of turnLastObservedAt) {
        const index = keptTurnIndex.get(turnItemId)
        if (index === undefined) {
          continue
        }
        const turnItem = output[index]!
        if (turnItem.body.kind !== 'turn' || turnItem.body.completedAt === undefined) {
          continue
        }
        const nextCompletedAt = clampCompletedAt(turnItem.body.startedAt, lastObservedAt)
        if (nextCompletedAt !== undefined && nextCompletedAt !== turnItem.body.completedAt) {
          output[index] = {
            ...turnItem,
            body: { ...turnItem.body, completedAt: nextCompletedAt }
          }
        }
      }
      return output
    }
  }
}
