import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../agent-session/journal/agent-session-journal-types'
import type { AgentSessionLatestTurn } from '../../../agent-session/agent-session-wire'
import { readAgentJournalTurn } from '../../../agent-session/lifecycle/records/agent-session-turn-record'
import type { NativeChatRole } from '../../native-chat-types'
import { isStructuredAgentSessionCommandTurn } from '../../../agent-session/requests/structured-agent-session-command-entry'
import { runningStructuredAgentSessionTurnScope } from '../../../agent-session/view/structured-agent-session-live-turn'
import { structuredAgentSessionOpeningSendIn } from '../../../agent-session/requests/structured-agent-session-opening-send'

type WaitingMessage = {
  id: string
  role?: NativeChatRole
  queued?: true
  unsent?: true
  sentWhileStopping?: true
  awaitsRetry?: true
  journalPosition?: unknown
}

function unrecorded(message: WaitingMessage): boolean {
  return (
    message.role === 'user' &&
    message.journalPosition === undefined &&
    message.unsent !== true &&
    message.awaitsRetry !== true
  )
}

type CurrentWork = { latestTurn?: AgentSessionLatestTurn | null; working?: boolean }

export function createNativeChatWaitingPredicate(
  items: readonly AgentJournalRenderItem[] | null | undefined,
  stopping: boolean,
  submissions: readonly AgentJournalSubmission[] | undefined,
  host: CurrentWork
): (message: WaitingMessage) => boolean {
  let behindHold: boolean | undefined
  let behindOpening: boolean | undefined
  return (message) => {
    if (!items) {
      return false
    }
    if (message.queued === true || (stopping && message.sentWhileStopping === true)) {
      behindHold ??= stopping || commandTurnRunning(items, host.latestTurn)
      if (behindHold) {
        return true
      }
    }
    if (message.queued !== true && !unrecorded(message)) {
      return false
    }
    behindOpening ??=
      host.working !== false &&
      submissions !== undefined &&
      structuredAgentSessionOpeningSendIn(items, submissions) !== null
    return behindOpening
  }
}

/** Place pending sends after live activity when host handover waits: during conversation commands (/compact), Stop, or a send still opening its turn.
 * Include this client’s unrecorded sends; ordinary running turns accept sends promptly, and pre-Stop sends stay put.
 * While a turn opens, later sends wait regardless of queue/publication state; queued positions precede the handover that moved the opening send. */
export function nativeChatMessagesWaitingBehindLiveTurn(
  messages: readonly WaitingMessage[],
  items: readonly AgentJournalRenderItem[] | null | undefined,
  stopping = false,
  submissions?: readonly AgentJournalSubmission[],
  /** Host current-work view excludes ended generations’ stale turns/sends. Older hosts omit it; fall back to rows. */
  host: CurrentWork = {}
): ReadonlySet<string> {
  const waits = createNativeChatWaitingPredicate(items, stopping, submissions, host)
  const waiting = new Set<string>()
  for (const message of messages) {
    if (waits(message)) {
      waiting.add(message.id)
    }
  }
  return waiting
}

function commandTurnRunning(
  items: readonly AgentJournalRenderItem[],
  latestTurn: AgentSessionLatestTurn | null | undefined
): boolean {
  const running = runningStructuredAgentSessionTurnScope({
    items,
    ...(latestTurn !== undefined ? { latestTurn } : {})
  })
  const bodyOf = (itemId: string) => items.find((item) => item.itemId === itemId)?.body
  return (
    running.kind === 'turn' &&
    isStructuredAgentSessionCommandTurn(readAgentJournalTurn(bodyOf(running.turnItemId)), bodyOf)
  )
}

/** An opening send owns the live turn; later waiting messages cannot replace its key. */
export function nativeChatOpeningTurnKey(
  messages: readonly { id: string }[],
  turnKeys: readonly (string | undefined)[],
  journal: {
    items: readonly AgentJournalRenderItem[]
    submissions: readonly AgentJournalSubmission[]
  }
): string | undefined {
  const opening = structuredAgentSessionOpeningSendIn(journal.items, journal.submissions)
  const index = opening === null ? -1 : messages.findIndex((message) => message.id === opening)
  return index === -1 ? undefined : turnKeys[index]
}
