// Derive settled-turn answers from the last assistant prose or system failure, plus prose before a steer, Stop-hook send-back, question or another reply, and a words reply right before an advisor card; the journal has no answer marker.
// Earlier work/recovered errors fold behind that answer, while failed turns end visibly on their error.
// Failed hooks never fail the turn: those that end it stay visible below the answer, earlier ones fold as work.

import { AGENT_SESSION_COMPACTION_SKIPPED_PRESENTATION } from '../../../agent-session/conversation-context/agent-session-compaction'
import { AGENT_SESSION_HOOK_SENT_BACK_PRESENTATION } from '../../../agent-session/journal/agent-session-hook-outcome'
import { AGENT_SESSION_GOAL_CHECK_PRESENTATION } from '../../../agent-session/thread-goals/agent-session-goal-check-display'
import { NATIVE_CHAT_GOAL_CHECK_SUMMARY } from '../turns/native-chat-thread-goal-rows'
import { AGENT_SESSION_MIO_STOP_PRESENTATION } from '../../../agent-session/lifecycle/stopping/agent-session-mio-stop'
import { AGENT_SESSION_TURN_NOTICE_PRESENTATION } from '../../../agent-session/journal/agent-session-turn-notice'
import { NATIVE_CHAT_ADVISOR_PRESENTATION } from '../notices/native-chat-notice'
import {
  nativeChatContentDraws,
  nativeChatTextOrContent
} from '../row-content/native-chat-row-content'
import { isStoppedBeforeStartBlock } from '../pending-sends/native-chat-stopped-before-start'
import { isGeneratedImageOperation, isImageOperation } from '../images/native-chat-generated-image'
import { isNativeChatAskCall } from '../../input/questions/native-chat-ask-row'
import type { NativeChatResolvedPrompt } from '../../input/questions/native-chat-resolution-receipt'
import {
  isBackgroundTaskBlock,
  isSubagentGroupBlock,
  type NativeChatBlock,
  type NativeChatMessage,
  type NativeChatRole
} from '../../native-chat-types'
import { isNativeChatMioCard } from '../../native-chat-mio-card'

/** Each surface supplies its own row-content results so folding sees exactly the prose it renders. */
export type NativeChatTurnFoldRow = {
  goalCheckAnswer?: boolean
  /** The turn this row belongs to; undefined before the first user message. */
  turnKey: string | undefined
  role: NativeChatRole
  /** Whether the row draws prose — the only thing that can be an answer. */
  rendersProse: boolean
  /** Invisible rows cannot justify a disclosure: they hide nothing. */
  draws: boolean
  /** Spawn/task rows outlive their turn and may be the only outcome report; never fold them. */
  outlivesTurn: boolean
  /** System failures compete as final answers so failed turns end on visible errors. */
  reportsFailure: boolean
  /** Plans and turn notices remain visible independently of the agent's answer. */
  explainsTurn: boolean
  /** A person's steer or a Stop hook's send-back interrupts the turn, so the prose before this row is an answer too. */
  endsAnswer: boolean
  /** An advisor card can land mid-run, so it marks only a reply drawn right before it that no work followed. */
  endsWordsReply: boolean
  /** The row puts a question to the person, who answers from the words that led up to it. */
  asks: boolean
  /** How an agent's spoken reply ends; a row draws its tool calls after its words, so `work` means work followed them. */
  replyEnd: 'words' | 'work' | undefined
  /** A hook failed; it reports on the turn without ending it. */
  failedHook: boolean
}

const rowFacts = new WeakMap<NativeChatMessage, NativeChatTurnFoldRow>()

/** Hosts store a failed hook as a red row carrying the hook's frame; the turn itself completed. */
function isFailedHookBlock(block: NativeChatBlock): boolean {
  const frame = block.type === 'text' && block.tone === 'error' ? block.providerFrame : undefined
  return (
    (frame?.provider === 'codex' && frame.kind === 'notification:hook/completed') ||
    (frame?.provider === 'claude' && frame.kind === 'message:system:hook_response')
  )
}

/** How the fold reads a transcript row, with the same derivation the row renders from. */
export function nativeChatTurnFoldRow(
  message: NativeChatMessage,
  turnKey: string | undefined,
  receipt: NativeChatResolvedPrompt | undefined
): NativeChatTurnFoldRow {
  if (receipt === undefined && message.blocks.length === 1 && message.blocks[0]?.type === 'text') {
    return deriveTurnFoldRow(message, turnKey)
  }
  let facts = rowFacts.get(message)
  if (!facts) {
    facts = deriveTurnFoldRow(message, turnKey)
    rowFacts.set(message, facts)
  }
  if (facts.turnKey === turnKey && receipt === undefined) {
    return facts
  }
  return {
    ...facts,
    turnKey,
    draws: receipt !== undefined || facts.draws,
    asks: receipt?.kind === 'question' || facts.asks
  }
}

function deriveTurnFoldRow(
  message: NativeChatMessage,
  turnKey: string | undefined
): NativeChatTurnFoldRow {
  const content = nativeChatTextOrContent(message.blocks)
  const textOnly = typeof content === 'string'
  const hasText = textOnly ? content.trim().length > 0 : content.hasText
  const hasTools = !textOnly && content.tools.length > 0
  const card = isNativeChatMioCard(message)
  const facts: NativeChatTurnFoldRow = {
    goalCheckAnswer: message.goalCheckAnswer === true,
    turnKey,
    role: message.role,
    rendersProse: hasText || (!textOnly && content.hasImages),
    draws: card || (textOnly ? hasText : nativeChatContentDraws(content)),
    outlivesTurn: card,
    reportsFailure: false,
    explainsTurn: false,
    // Another agent's message and an orphaned tool result are work inside the turn, not a person's boundary.
    endsAnswer: message.role === 'user' && message.from === undefined && !hasTools,
    endsWordsReply: false,
    failedHook: false,
    asks: false,
    replyEnd: undefined
  }
  let generatedImage = false
  for (const block of message.blocks) {
    if (block.type !== 'text') {
      // Use raw roster blocks: empty rosters render no block, making their plain-text twin the sole spawn record.
      facts.outlivesTurn ||= isSubagentGroupBlock(block) || isBackgroundTaskBlock(block)
      facts.asks ||= isNativeChatAskCall(block)
      continue
    }
    const { presentation } = block
    // A row about Mio's own stop is stored red for clients that predate it; it reports no failure.
    if (block.tone === 'error' || block.failure?.kind === 'usageLimitReached') {
      const failedHook = isFailedHookBlock(block)
      facts.failedHook ||= failedHook
      facts.reportsFailure ||= presentation !== AGENT_SESSION_MIO_STOP_PRESENTATION && !failedHook
    }
    if (presentation === undefined) {
      continue
    }
    const closesAnswer =
      presentation === AGENT_SESSION_HOOK_SENT_BACK_PRESENTATION ||
      presentation === AGENT_SESSION_GOAL_CHECK_PRESENTATION
    facts.endsAnswer ||= closesAnswer
    facts.endsWordsReply ||= presentation === NATIVE_CHAT_ADVISOR_PRESENTATION
    facts.outlivesTurn ||= isStoppedBeforeStartBlock(block)
    facts.rendersProse &&= !isImageOperation(block)
    generatedImage ||= isGeneratedImageOperation(block)
    facts.explainsTurn ||=
      closesAnswer ||
      presentation === 'plan-document' ||
      presentation === 'compaction' ||
      presentation === AGENT_SESSION_COMPACTION_SKIPPED_PRESENTATION ||
      presentation === AGENT_SESSION_MIO_STOP_PRESENTATION ||
      presentation === AGENT_SESSION_TURN_NOTICE_PRESENTATION ||
      presentation === NATIVE_CHAT_GOAL_CHECK_SUMMARY
  }
  facts.explainsTurn ||=
    generatedImage && message.blocks.some((block) => block.type === 'image-ref')
  if (
    message.role === 'assistant' &&
    facts.rendersProse &&
    hasText &&
    !facts.outlivesTurn &&
    !facts.explainsTurn
  ) {
    facts.replyEnd = hasTools ? 'work' : 'words'
  }
  return facts
}

export type NativeChatTurnFold = {
  /** Rows a folded turn must not draw, by index. */
  foldedRows: ReadonlySet<number>
  /** Offer disclosure only for turns that actually hide rows. */
  foldableTurnKeys: ReadonlySet<string>
}

export const NATIVE_CHAT_EMPTY_TURN_FOLD: NativeChatTurnFold = {
  foldedRows: new Set(),
  foldableTurnKeys: new Set()
}

function isAnswerCandidate(row: NativeChatTurnFoldRow): boolean {
  return (
    row.rendersProse && (row.role === 'assistant' || (row.role === 'system' && row.reportsFailure))
  )
}

function canFoldRow(row: NativeChatTurnFoldRow): boolean {
  return row.role !== 'user' && row.draws && !row.outlivesTurn && !row.explainsTurn
}

function hasWorkBeforeFinalAnswers(
  rows: readonly NativeChatTurnFoldRow[],
  settledTurnKeys: ReadonlySet<string>
): boolean {
  const answered = new Set<string>()
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index]!
    const { turnKey } = row
    if (turnKey === undefined || row.role === 'user' || !settledTurnKeys.has(turnKey)) {
      continue
    }
    if (isAnswerCandidate(row) && !answered.has(turnKey)) {
      answered.add(turnKey)
    } else if (canFoldRow(row)) {
      return true
    }
  }
  return false
}

/** Last assistant prose/system failure per turn, before each steer or send-back, leading into each question, and before another reply; no answer means fold all work. */
export function nativeChatTurnAnswerRows(
  rows: readonly NativeChatTurnFoldRow[]
): ReadonlySet<number> {
  const answers = new Set<number>()
  const latest = new Map<string, number>()
  const previousDrawn = new Map<string, number>()
  const lastThought = new Map<string, number>()
  // Later piece -> earlier piece of one reply split by thinking; the pieces show or fold together.
  const splitFrom = new Map<number, number>()
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!
    if (row.goalCheckAnswer) {
      answers.add(index)
    }
    if (row.turnKey === undefined) {
      continue
    }
    const answer = latest.get(row.turnKey)
    const previous = previousDrawn.get(row.turnKey)
    if (
      answer !== undefined &&
      (row.endsAnswer ||
        (row.endsWordsReply && previous === answer && rows[answer]?.replyEnd === 'words'))
    ) {
      answers.add(answer)
      latest.delete(row.turnKey)
    }
    if (row.draws && row.role === 'reasoning') {
      lastThought.set(row.turnKey, index)
    } else if (row.draws) {
      // Back-to-back replies within a turn all stay visible; a reply that work follows folds.
      if (previous !== undefined && rows[previous]?.replyEnd === 'words' && row.replyEnd) {
        if ((lastThought.get(row.turnKey) ?? -1) > previous) {
          splitFrom.set(index, previous)
        } else {
          answers.add(previous)
        }
      }
      previousDrawn.set(row.turnKey, index)
    }
    if (isAnswerCandidate(row)) {
      latest.set(row.turnKey, index)
    }
    // Words lead into a question from its own row or the row drawn just before it.
    const asker = row.asks ? latest.get(row.turnKey) : undefined
    if (asker !== undefined && (asker === index || asker === previous)) {
      answers.add(asker)
    }
  }
  for (const index of latest.values()) {
    answers.add(index)
  }
  for (const answer of answers) {
    const piece = splitFrom.get(answer)
    if (piece !== undefined) {
      answers.add(piece)
    }
  }
  return answers
}

function lastWorkAfterHook(rows: readonly NativeChatTurnFoldRow[], hookIndex: number) {
  const lastWork = new Map<string, number>()
  for (let index = hookIndex + 1; index < rows.length; index++) {
    const row = rows[index]!
    if (row.turnKey !== undefined && row.draws && !row.failedHook) {
      lastWork.set(row.turnKey, index)
    }
  }
  return lastWork
}

/** Fold settled, unexpanded turns when they gain a duration/status row. Running turns stay open; newly settled turns start collapsed without separate disclosure cleanup. */
export function nativeChatTurnFold({
  rows,
  settledTurnKeys,
  expandedTurnKeys
}: {
  rows: readonly NativeChatTurnFoldRow[]
  settledTurnKeys: ReadonlySet<string>
  expandedTurnKeys: ReadonlySet<string>
}): NativeChatTurnFold {
  if (!settledTurnKeys.size || !hasWorkBeforeFinalAnswers(rows, settledTurnKeys)) {
    return NATIVE_CHAT_EMPTY_TURN_FOLD
  }
  const answers = nativeChatTurnAnswerRows(rows)
  let lastWorkByTurn: Map<string, number> | undefined
  const foldedRows = new Set<number>()
  const foldableTurnKeys = new Set<string>()
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!
    const { turnKey } = row
    // User anchors, durable task/roster reports and turn explanations remain outside the fold.
    if (turnKey === undefined || !canFoldRow(row) || !settledTurnKeys.has(turnKey)) {
      continue
    }
    // No-prose turns fold wholly behind the status anchor instead of leaving every command expanded.
    if (answers.has(index)) {
      continue
    }
    if (row.failedHook) {
      lastWorkByTurn ??= lastWorkAfterHook(rows, index)
      if (index > (lastWorkByTurn.get(turnKey) ?? -1)) {
        continue
      }
    }
    foldableTurnKeys.add(turnKey)
    if (!expandedTurnKeys.has(turnKey)) {
      foldedRows.add(index)
    }
  }
  return { foldedRows, foldableTurnKeys }
}
