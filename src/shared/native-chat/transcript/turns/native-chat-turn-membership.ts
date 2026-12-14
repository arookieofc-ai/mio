import {
  extendScopedTurns,
  newestNativeChatUserTurnKey,
  scopedMembership,
  type ScopedTurnIndex
} from './native-chat-live-turn-membership'
// Share desktop/mobile keys anchored on the opening user entry or provider-resumed turn record.
// Explicit conversation/missing-turn scopes own no turn; legacy hosts fall back to journal order, then position.

import { agentJournalSubmissionKey } from '../../../agent-session/journal/agent-session-journal-item-key'
import { isRootAgentJournalItem } from '../../../agent-session/journal/agent-session-journal-producer'
import { isQueuedAgentJournalSubmission } from '../../../agent-session/requests/agent-session-queued-submission'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission,
  AgentJournalTurnLifecycle
} from '../../../agent-session/journal/agent-session-journal-types'
import { readAgentJournalTurnFields } from '../../../agent-session/lifecycle/records/agent-session-turn-record'
import {
  nativeChatJournalOrderTurns,
  nativeChatPositionalTurnKeys,
  nativeChatRowTurnKeys,
  nativeChatTurnDrawOrder,
  nativeChatUserRowOpensTurn,
  type NativeChatOpensTurn,
  type NativeChatTurnMember
} from './native-chat-turn-grouping'
import { dispatchWasWithdrawn } from '../../../agent-session/requests/structured-agent-session-dispatch-rejection'
import { inSendOrder } from '../pending-sends/native-chat-send-order'
import { runningStructuredAgentSessionTurnScope } from '../../../agent-session/view/structured-agent-session-live-turn'
import { nativeChatOpeningTurnKey } from './native-chat-messages-waiting-behind-live-turn'
import type { AgentSessionLatestTurn } from '../../../agent-session/agent-session-wire'
import { nativeChatTurnRowAttribution } from './native-chat-turn-row-attribution'

/** Turn scopes identify hosts that also run /compact through the send path; older hosts omit them. */
export function hostStatesTurnScopes(items: readonly AgentJournalRenderItem[]): boolean {
  return items.some((item) => item.turnScope !== undefined)
}

export type NativeChatTurnJournal = {
  items: readonly AgentJournalRenderItem[]
  submissions: readonly AgentJournalSubmission[]
  /** Host’s latest turn anchors live rows when its record is unloaded; older hosts omit it. */
  latestTurn?: AgentSessionLatestTurn | null
  /** The host's answer to whether the session's own agent is working; absent from older hosts. */
  working?: boolean
}

/** Map root records to present user openers via direct/provider-adopted ids; older unnamed records use the nearest preceding user row.
 * Before Codex echoes an opener, use its in-flight submission or host-attributed take-back; otherwise anchor on the record.
 * A steer may echo the shared provider key first, but the earliest in-flight send opened the turn. */
export function structuredAgentTurnAnchors(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[] = [],
  /** Anchored too while it runs with its record above the loaded rows; nothing loaded precedes it. */
  latestTurn?: AgentSessionLatestTurn | null
): ReadonlyMap<string, string> {
  const userItemIds = new Set<string>()
  for (const { body, turnScope, itemId } of items) {
    if (body.kind === 'message' && body.role === 'user' && turnScope?.kind !== 'unknown') {
      userItemIds.add(itemId)
    }
  }
  const aliases = new Map<string, string>()
  // Codex steers reuse the running turn’s provider key; the earliest submission naming it is the opener.
  for (const submission of submissions) {
    if (submission.providerItemId && !aliases.has(submission.providerItemId)) {
      aliases.set(submission.providerItemId, agentJournalSubmissionKey(submission.clientMessageId))
    }
  }
  // Handed over and not echoed yet; a send still queued opens nothing ahead of a turn record.
  const inFlight = new Set(
    submissions
      .filter(
        (submission) =>
          submission.dispatchState === 'pending' &&
          !submission.providerItemId &&
          !isQueuedAgentJournalSubmission(submission)
      )
      .map((submission) => agentJournalSubmissionKey(submission.clientMessageId))
  )
  const steeredInto = new Map<string, string>()
  if (inFlight.size && aliases.size) {
    for (const { turnScope, itemId } of items) {
      if (turnScope?.kind === 'turn' && userItemIds.has(itemId)) {
        steeredInto.set(itemId, turnScope.turnItemId)
      }
    }
  }
  // Stop may take back an opener before its provider echo; host answeredInTurn names the turn or explicit none. Older records fall back to journal order.
  const takenBack = submissions.filter(
    (submission) =>
      !submission.providerItemId &&
      submission.queuedMessageId === undefined &&
      submission.resolvedAt !== null &&
      dispatchWasWithdrawn(submission)
  )
  const itemsById =
    takenBack.length > 0 ? new Map(items.map((item) => [item.itemId, item])) : undefined
  const openedBy = stoppedTurnOpeners(takenBack)
  const unstated = inSendOrder(
    takenBack
      .filter((submission) => submission.answeredInTurn === undefined)
      .flatMap((submission) => {
        const sent = itemsById?.get(agentJournalSubmissionKey(submission.clientMessageId))
        return sent ? [{ sent, submission }] : []
      }),
    ({ submission }) => submission
  )
  const claimed = new Set<string>()
  const anchors = new Map<string, string>()
  let precedingUserItemId: string | null = null
  let inFlightSinceLastTurn: string | null = null
  for (const item of items) {
    if (item.turnScope?.kind === 'unknown') {
      precedingUserItemId = null
      continue
    }
    if (userItemIds.has(item.itemId)) {
      precedingUserItemId = item.itemId
      if (inFlightSinceLastTurn === null && inFlight.has(item.itemId)) {
        inFlightSinceLastTurn = item.itemId
      }
      continue
    }
    const turn = readAgentJournalTurnFields(item.body)
    if (!turn || !isRootAgentJournalItem(item)) {
      continue
    }
    let anchor = anchorOf(
      item.itemId,
      turn,
      userItemIds,
      aliases,
      steeredInto,
      precedingUserItemId,
      inFlightSinceLastTurn
    )
    const key = turn.userItemId
    const unresolved =
      key !== undefined && !userItemIds.has(key) && !userItemIds.has(aliases.get(key) ?? '')
    // A record naming itself is a turn the provider resumed on its own: no send opened it.
    if (unresolved && key !== item.itemId) {
      const named = openedBy.get(item.itemId)
      if (named !== undefined && itemsById?.has(named)) {
        anchor = named
      } else if (anchor === item.itemId) {
        const opener = unstated.find(
          ({ sent, submission }) =>
            !claimed.has(sent.itemId) && sentBeforeAndTakenBackAfter(item, turn, submission, sent)
        )
        if (opener) {
          claimed.add(opener.sent.itemId)
          anchor = opener.sent.itemId
        }
      }
    }
    anchors.set(item.itemId, anchor)
    inFlightSinceLastTurn = null
  }
  // Only while running: an ended turn's tail would otherwise regroup when the next turn opens.
  if (latestTurn?.turn.state === 'running' && !anchors.has(latestTurn.itemId)) {
    anchors.set(
      latestTurn.itemId,
      anchorOf(latestTurn.itemId, latestTurn.turn, userItemIds, aliases, steeredInto, null, null)
    )
  }
  return anchors
}

/** Only taken-back sends with answeredInTurn.via:start open turns; steers and unknown newer modes do not. */
export function stoppedTurnOpeners(
  takenBack: readonly AgentJournalSubmission[]
): ReadonlyMap<string, string> {
  const openers = new Map<string, string>()
  for (const { answeredInTurn, clientMessageId } of takenBack) {
    if (answeredInTurn?.via === 'start' && !openers.has(answeredInTurn.turnItemId)) {
      openers.set(answeredInTurn.turnItemId, agentJournalSubmissionKey(clientMessageId))
    }
  }
  return openers
}

/** For old chats lacking turn attribution, preserve sent-sequence journal placement across take-back.
 * Temporary until a host floor: when neither field exists, use row position/times despite resume’s whole-second timestamp rewriting. */
function sentBeforeAndTakenBackAfter(
  record: AgentJournalRenderItem,
  turn: AgentJournalTurnLifecycle,
  submission: AgentJournalSubmission,
  sent: AgentJournalRenderItem
): boolean {
  if (submission.submittedSequence !== undefined) {
    return submission.submittedSequence < record.sequence && record.sequence < sent.sequence
  }
  if (turn.startedAt === undefined || submission.resolvedAt === null) {
    return false
  }
  const sentBefore = sent.sequence < record.sequence || submission.submittedAt <= turn.startedAt
  return sentBefore && turn.startedAt <= submission.resolvedAt
}

function anchorOf(
  turnItemId: string,
  turn: AgentJournalTurnLifecycle,
  userItemIds: ReadonlySet<string>,
  aliases: ReadonlyMap<string, string>,
  steeredInto: ReadonlyMap<string, string>,
  precedingUserItemId: string | null,
  inFlightUserItemId: string | null
): string {
  const key = turn.userItemId
  if (key === undefined) {
    return precedingUserItemId ?? turnItemId
  }
  if (userItemIds.has(key)) {
    return key
  }
  const aliased = aliases.get(key)
  if (aliased === undefined || !userItemIds.has(aliased)) {
    return inFlightUserItemId ?? turnItemId
  }
  return inFlightUserItemId !== null && steeredInto.get(aliased) === turnItemId
    ? inFlightUserItemId
    : aliased
}

export type NativeChatTurnMembership = {
  /** Each row's turn by index: the anchor of the turn it belongs to, or undefined for none. */
  turnKeys: (string | undefined)[]
  /** Running root turn’s anchor, otherwise newest user turn awaiting opening; provider-resumed turns need no user row. */
  liveTurnKey: string | undefined
  drawOrder: readonly number[] | null
  /** Live key whose record is unloaded; its loaded tail must not be totaled as a complete turn. */
  partialTurnKey?: string
  /** Rows whose source cannot identify a turn, including when live work has no anchor yet. */
  unresolvedRowIds?: ReadonlySet<string>
}

const loadedTurnAnchors = new WeakMap<
  readonly AgentJournalRenderItem[],
  { submissions: readonly AgentJournalSubmission[]; anchors: ReadonlyMap<string, string> }
>()

export function selectStructuredAgentTurnAnchors(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[],
  latestTurn?: AgentSessionLatestTurn | null
): ReadonlyMap<string, string> {
  const prior = loadedTurnAnchors.get(items)
  const running = latestTurn?.turn.state === 'running'
  if (prior?.submissions === submissions && (!running || prior.anchors.has(latestTurn.itemId))) {
    return prior.anchors
  }
  const anchors = structuredAgentTurnAnchors(items, submissions, latestTurn)
  if (!running && items.length) {
    loadedTurnAnchors.set(items, { submissions, anchors })
  }
  return anchors
}

function indexScopedTurns(
  journal: NativeChatTurnJournal,
  anchors = structuredAgentTurnAnchors(journal.items, journal.submissions, journal.latestTurn)
): ScopedTurnIndex {
  const scopes = new Map<string, AgentJournalRenderItem['turnScope']>()
  for (const item of journal.items) {
    scopes.set(item.itemId, item.turnScope)
  }
  return { journal, anchors, scopes, anchoring: new Set(anchors.values()) }
}

export function createNativeChatTurnMembershipSelector(): typeof nativeChatTurnMembership {
  let prior: ScopedTurnIndex | undefined
  return (messages, journal, opensTurn = nativeChatUserRowOpensTurn) => {
    if (!journal || !hostStatesTurnScopes(journal.items)) {
      prior = undefined
      return nativeChatTurnMembership(messages, journal, opensTurn)
    }
    if (!prior || !extendScopedTurns(prior, journal)) {
      const anchors = selectStructuredAgentTurnAnchors(
        journal.items,
        journal.submissions,
        journal.latestTurn
      )
      prior = indexScopedTurns(journal, anchors)
    }
    return scopedMembership(messages, prior, opensTurn)
  }
}

/** Anchoring/unscoped user entries key themselves; steers take their owning turn. Legacy hosts use journal-order keys.
 * opensTurn narrows anchors in interleaved streams; unsent messages belong to no turn and never become live. */
export function nativeChatTurnMembership(
  messages: readonly NativeChatTurnMember[],
  journal?: NativeChatTurnJournal | null,
  opensTurn: NativeChatOpensTurn = nativeChatUserRowOpensTurn
): NativeChatTurnMembership {
  const opens: NativeChatOpensTurn = (message) =>
    !('unsent' in message && message.unsent === true) && opensTurn(message)
  if (!journal) {
    const turnKeys = withoutUnsent(messages, nativeChatPositionalTurnKeys(messages, opens))
    return {
      turnKeys,
      liveTurnKey: turnKeys.findLast((turnKey) => turnKey !== undefined),
      drawOrder: null
    }
  }
  if (hostStatesTurnScopes(journal.items)) {
    return scopedMembership(messages, indexScopedTurns(journal), opensTurn)
  }
  const anchors = structuredAgentTurnAnchors(journal.items, journal.submissions, journal.latestTurn)
  const running = runningStructuredAgentSessionTurnScope(journal)
  const { recordKeys, journalKeys, openers } = nativeChatJournalOrderTurns(journal.items, anchors)
  const rowKeys = nativeChatTurnRowAttribution(messages, journal.items, journalKeys)
  const turnKeys = withoutUnsent(messages, nativeChatRowTurnKeys(messages, rowKeys, opens))
  const runningNamed = running.kind === 'turn' ? recordKeys.get(running.turnItemId) : null
  return {
    turnKeys,
    liveTurnKey:
      runningNamed ??
      nativeChatOpeningTurnKey(messages, turnKeys, journal) ??
      newestNativeChatUserTurnKey(messages, turnKeys),
    drawOrder: nativeChatTurnDrawOrder(messages, turnKeys, openers)
  }
}

/** An unsent row neither keys a turn nor inherits the one before it. */
function withoutUnsent(
  messages: readonly NativeChatTurnMember[],
  turnKeys: (string | undefined)[]
): (string | undefined)[] {
  return turnKeys.map((turnKey, index) => (messages[index]?.unsent === true ? undefined : turnKey))
}
