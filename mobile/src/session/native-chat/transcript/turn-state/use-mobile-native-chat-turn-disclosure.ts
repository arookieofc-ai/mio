import { useMobileNativeChatGeneratedImageAnswers } from '../message-content/use-mobile-native-chat-generated-image-answers'
import { useMobileNativeChatTurnDiffs } from './use-mobile-native-chat-turn-diffs'
import type { MobileNativeChatTurnRow } from '../projection/use-mobile-native-chat-row-props'
import { useCallback, useMemo } from 'react'
import { nativeChatAutomationTurnKeys } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-automation-turns'
import { nativeChatActingTurnKeys } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-acting-turns'
import { useMobileNativeChatScopedOpenKeys } from './use-mobile-native-chat-scoped-open-keys'
import { useMobileNativeChatTurnOrder } from './use-mobile-native-chat-turn-order'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import type { NativeChatTaskListPredecessors } from '../../../../../../src/shared/native-chat/input/task-lists/native-chat-task-list-history'
import { nativeChatReasoningDisclosureKey } from '../../../../../../src/shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import { mobileNativeChatSettledReplyActions } from './mobile-native-chat-reply-actions'
import { mobileLiveLineDetails, mobileLiveLineGate } from './mobile-native-chat-live-line-gate'
import { nativeChatLiveLine } from '../../../../../../src/shared/native-chat/transcript/row-content/native-chat-live-line'
import type {
  NativeChatSettledTurns,
  NativeChatTurnStatus
} from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-turn-status'
import { isNativeChatRowInLiveWorkingTurn } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-live-turn-membership'
import type { NativeChatTurnJournal } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-turn-membership'
import { nativeChatMessagesWaitingBehindLiveTurn } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-messages-waiting-behind-live-turn'
import { NATIVE_CHAT_STREAMING_ID } from '../../../../../../src/shared/native-chat/transcript/streaming/native-chat-streaming'
import type { NativeChatResolvedPrompt } from '../../../../../../src/shared/native-chat/input/questions/native-chat-resolution-receipt'
import { useMobileNativeChatTranscriptRows } from './use-mobile-native-chat-transcript-rows'
import type { MobileNativeChatRunPresentation } from '../projection/mobile-native-chat-run-descriptors'
import { nativeChatTurnBarRows } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-turn-grouping'
import { useMobileNativeChatTurnStatus } from './use-mobile-native-chat-turn-status'
import { mobileNativeChatQuietTurns } from './mobile-native-chat-quiet-turns'
import { structuredAgentTurnOpeningSendPending } from '../../../../../../src/shared/agent-session/view/structured-agent-session-turn-timing'
import { noteRevisedInPlace } from '../../../../../../src/shared/agent-session/view/revised-in-place-lists'

export type MobileNativeChatLiveLine = NonNullable<ReturnType<typeof mobileLiveLineDetails>>

function withReply(rows: readonly NativeChatMessage[], index: number, reply: NativeChatMessage) {
  const updated = rows.slice()
  updated[index] = reply
  noteRevisedInPlace(updated, rows, [index])
  return updated
}

export function useMobileNativeChatTurnDisclosure({
  messages,
  enabled,
  isWorking,
  workingStartedAt,
  settledTurns,
  turnJournal: journal = null,
  thinking = false,
  activityText = null,
  stopping = false,
  lineYields = false,
  receipts,
  scopeKey,
  showsTurnDiffs = true
}: {
  messages: readonly NativeChatMessage[]
  enabled: boolean
  isWorking: boolean
  workingStartedAt?: number | null
  settledTurns?: NativeChatSettledTurns | null
  turnJournal?: NativeChatTurnJournal | null
  thinking?: boolean
  activityText?: string | null
  stopping?: boolean
  lineYields?: boolean
  receipts?: ReadonlyMap<string, NativeChatResolvedPrompt> | null
  scopeKey: string
  /** Off in a bot's chat, whose own edits are scratch files: its workers do the code work. */
  showsTurnDiffs?: boolean
}): {
  active: NativeChatTurnStatus | null
  presentation: MobileNativeChatRunPresentation
  taskListPredecessors: ReadonlyMap<string, NativeChatTaskListPredecessors>
  activeActivityText: string | null
  onToggleTurn: (turnKey: string) => void
  resolveRow: (index: number, message: NativeChatMessage) => MobileNativeChatTurnRow
  listMessages: readonly NativeChatMessage[]
  waitingRows: readonly { item: NativeChatMessage; index: number }[]
  liveLine: MobileNativeChatLiveLine | null
  onToggleReasoning: (key: string) => void
} {
  const {
    rows: sourceRows,
    turnJournal,
    taskListPredecessors,
    reply,
    tailIndex,
    turnKeys,
    liveTurnKey,
    unresolvedRowIds,
    partialTurnKey
  } = useMobileNativeChatTurnOrder(messages, enabled, journal)
  const { active, activeTurnKey, completedByTurn } = useMobileNativeChatTurnStatus({
    turnKeys,
    liveTurnKey,
    enabled,
    // The clock starts once the host has the opening message.
    isWorking:
      isWorking && !structuredAgentTurnOpeningSendPending(liveTurnKey, turnJournal?.submissions),
    workingStartedAt,
    settledTurns,
    thinking,
    scopeKey
  })
  const tailTurn = turnKeys[tailIndex]
  const settled = tailTurn !== undefined && completedByTurn[tailTurn] !== undefined
  const imageSources = useMemo(
    () => (reply && settled ? withReply(sourceRows, tailIndex, reply) : sourceRows),
    [reply, settled, sourceRows, tailIndex]
  )
  const rows = useMobileNativeChatGeneratedImageAnswers(
    enabled,
    imageSources,
    turnKeys,
    completedByTurn
  )
  const currentRows = useMemo(
    () => (reply && !settled ? withReply(rows, tailIndex, reply) : rows),
    [reply, rows, settled, tailIndex]
  )
  const summaries = useMobileNativeChatTurnDiffs(
    rows,
    enabled,
    showsTurnDiffs,
    turnKeys,
    partialTurnKey
  )
  const quiet = useMemo(
    () => (enabled ? mobileNativeChatQuietTurns(rows, turnKeys, completedByTurn, summaries) : null),
    [completedByTurn, enabled, rows, summaries, turnKeys]
  )
  const waitingIds = useMemo(
    () =>
      enabled
        ? nativeChatMessagesWaitingBehindLiveTurn(
            rows,
            turnJournal?.items,
            stopping,
            turnJournal?.submissions,
            turnJournal ?? {}
          )
        : null,
    [enabled, rows, stopping, turnJournal]
  )
  const waiting = useMemo(() => {
    if (!waitingIds?.size && !quiet?.ids.size) {
      return { listMessages: currentRows, waitingRows: [], indexById: null }
    }
    const shown = quiet?.shown ?? rows
    const latest = reply && !settled ? withReply(shown, tailIndex, reply) : shown
    return {
      // Rows merged into a later one are among the quiet ids, and draw inside it.
      listMessages: latest.filter(
        (message) => !waitingIds?.has(message.id) && !quiet?.ids.has(message.id)
      ),
      waitingRows: currentRows.flatMap((item, index) =>
        waitingIds?.has(item.id) ? [{ item, index }] : []
      ),
      indexById: new Map(currentRows.map((message, index) => [message.id, index]))
    }
  }, [currentRows, quiet, reply, rows, settled, tailIndex, waitingIds])
  const [expandedTurnIds, toggleExpandedTurn] = useMobileNativeChatScopedOpenKeys(scopeKey)
  const [expandedReasoning, toggleReasoning] = useMobileNativeChatScopedOpenKeys(scopeKey)
  const [openUserMessages, toggleUserMessage] = useMobileNativeChatScopedOpenKeys(scopeKey)
  const bars = useMemo(() => nativeChatTurnBarRows(rows, turnKeys), [rows, turnKeys])
  const automationTurns = useMemo(
    () => nativeChatAutomationTurnKeys(rows, turnKeys),
    [rows, turnKeys]
  )
  const actingTurns = useMemo(() => nativeChatActingTurnKeys(rows, turnKeys), [rows, turnKeys])

  const inLiveWorkingTurn = useCallback(
    (index: number) =>
      isNativeChatRowInLiveWorkingTurn(
        turnKeys[index],
        liveTurnKey,
        enabled && isWorking,
        unresolvedRowIds?.has(rows[index]!.id)
      ),
    [enabled, isWorking, liveTurnKey, turnKeys, unresolvedRowIds, rows]
  )
  const activeActivityText = enabled && isWorking ? (activityText ?? null) : null
  // Copy and ⋯ mark the end of the agent's work: none on its newest reply while it still works.
  const replyActionIndices = useMemo(
    () => mobileNativeChatSettledReplyActions(currentRows, turnKeys, inLiveWorkingTurn, isWorking),
    [currentRows, inLiveWorkingTurn, isWorking, turnKeys]
  )
  const gate = mobileLiveLineGate(enabled, isWorking, active, rows, liveTurnKey, turnKeys)
  const line = useMemo(
    () =>
      nativeChatLiveLine({
        draws: gate.working && !lineYields,
        thinking: active?.thinking === true,
        stopping,
        activityText: activeActivityText,
        messages: currentRows,
        inLiveWorkingTurn
      }),
    [active, activeActivityText, gate.working, inLiveWorkingTurn, lineYields, currentRows, stopping]
  )
  const liveReasoningId = line?.reasoning?.message.id
  const liveLine = useMemo<MobileNativeChatLiveLine | null>(
    () => mobileLiveLineDetails(line, gate.awaitsAgent, expandedReasoning),
    [expandedReasoning, gate.awaitsAgent, line]
  )
  const { fold, trailingRunIndex, workRuns, activityJoins } = useMobileNativeChatTranscriptRows({
    enabled,
    rows,
    runRows: reply?.role === 'reasoning' && reply.id !== liveReasoningId ? currentRows : rows,
    turnKeys,
    receipts,
    completedByTurn,
    expandedTurnKeys: expandedTurnIds,
    liveReasoningId,
    turnDiffs: summaries,
    turnBars: { bars, quiet, active, activeTurnKey }
  })
  const presentation = useMemo(
    () => ({ rows: currentRows, workRuns, turnKeys, receipts }),
    [currentRows, workRuns, turnKeys, receipts]
  )
  const latestAssistantId = useMemo(
    () => waiting.listMessages.findLast((row) => row.role === 'assistant')?.id ?? null,
    [waiting.listMessages]
  )
  const resolveRow = useCallback(
    (listIndex: number, message: NativeChatMessage): MobileNativeChatTurnRow => {
      const index = waiting.indexById?.get(message.id) ?? listIndex
      const turnKey = turnKeys[index]
      const bar = turnKey === undefined ? undefined : bars.get(turnKey)
      const turnStatus =
        enabled && turnKey !== undefined && bar?.index === index && !quiet?.turns.has(turnKey)
          ? turnKey === activeTurnKey
            ? active
            : (completedByTurn[turnKey] ?? null)
          : null
      return {
        turnDiff: summaries.get(message.id),
        turnStatus,
        ...(bar?.above === true && turnStatus !== null ? { turnStatusAbove: true } : {}),
        turnExpanded: turnKey ? expandedTurnIds.has(turnKey) : false,
        // Pass row keys to one stable handler; per-row closures defeat memoization and render-time ref caches can leak discarded state.
        turnKey: turnKey && fold.foldableTurnKeys.has(turnKey) ? turnKey : undefined,
        ...(turnKey === message.id ? { opensTurn: true as const } : {}),
        ...(turnKey !== undefined && automationTurns.has(turnKey)
          ? { inAutomationTurn: true as const }
          : {}),
        ...(turnKey !== undefined && actingTurns.has(turnKey)
          ? { inActingTurn: true as const }
          : {}),
        ...(fold.foldedRows.has(index) ? { foldedAway: true } : {}),
        // Without a user boundary, session working state remains authoritative; bridge chat knows only its synthetic stream row is live.
        activeTurnIsWorking: enabled
          ? inLiveWorkingTurn(index)
          : isWorking && message.id === NATIVE_CHAT_STREAMING_ID,
        trailingRun:
          index === trailingRunIndex ||
          (workRuns.heads.get(index)?.includes(rows[trailingRunIndex]!) ?? false),
        ...(workRuns.heads.has(index)
          ? { workRun: workRuns.heads.get(index), openReasoning: expandedReasoning }
          : {}),
        ...(workRuns.joined.has(index) ? { joinsWorkRun: true } : {}),
        ...(activityJoins.has(index) ? { activityJoin: activityJoins.get(index) } : {}),
        mayStillGrow: !lineYields && message.id === latestAssistantId,
        ...(message.role === 'assistant' && !replyActionIndices.has(index)
          ? { withoutMeta: true as const }
          : {}),
        reasoningIsLive: message.id === liveReasoningId,
        reasoningExpanded:
          message.role === 'reasoning' &&
          expandedReasoning.has(nativeChatReasoningDisclosureKey(message.id)),
        onToggleReasoning: toggleReasoning,
        userMessageOpen: message.role === 'user' && openUserMessages.has(message.id),
        onToggleUserMessage: toggleUserMessage
      }
    },
    [
      turnKeys,
      automationTurns,
      actingTurns,
      summaries,
      waiting,
      quiet,
      bars,
      enabled,
      activeTurnKey,
      active,
      completedByTurn,
      expandedTurnIds,
      inLiveWorkingTurn,
      trailingRunIndex,
      workRuns,
      activityJoins,
      fold,
      rows,
      latestAssistantId,
      replyActionIndices,
      lineYields,
      liveReasoningId,
      expandedReasoning,
      toggleReasoning,
      isWorking,
      openUserMessages,
      toggleUserMessage
    ]
  )

  return {
    active,
    presentation,
    taskListPredecessors,
    activeActivityText,
    onToggleTurn: toggleExpandedTurn,
    resolveRow,
    listMessages: waiting.listMessages,
    waitingRows: waiting.waitingRows,
    liveLine,
    onToggleReasoning: toggleReasoning
  }
}
