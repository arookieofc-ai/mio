import type { Translate } from '@/i18n/use-translate'
import { isNativeChatMioCard } from '../../../../../../shared/native-chat/native-chat-mio-card'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatTranscriptSlotsInput } from './native-chat-transcript-input'
import {
  buildNativeChatTranscript,
  transcriptForkPoint,
  type NativeChatTranscriptSlot
} from './native-chat-transcript-slots'

type Inputs = Omit<NativeChatTranscriptSlotsInput, 'messages'>
type Transcript = ReturnType<typeof buildNativeChatTranscript>

function endsInLiveResponse(slots: readonly NativeChatTranscriptSlot[], turnKey: string): boolean {
  const last = slots.at(-1)
  return (
    last?.kind === 'message' &&
    last.turnKey === turnKey &&
    last.latestResponse === true &&
    last.trailingRun
  )
}

export function rebuildAppendedLiveTurn(
  previous: { input: Inputs; rows: readonly NativeChatMessage[]; built: Transcript },
  input: Inputs,
  messages: readonly NativeChatMessage[],
  translate?: Translate
): Transcript | undefined {
  const { input: prior, rows, built } = previous
  const { liveTurnKey, turnKeys } = input
  if (
    messages.length <= rows.length ||
    turnKeys.length !== messages.length ||
    prior.turnKeys.length !== rows.length ||
    !liveTurnKey ||
    prior.liveTurnKey !== liveTurnKey ||
    !input.isWorking ||
    !prior.isWorking ||
    prior.turnStatuses !== input.turnStatuses ||
    input.turnStatuses.completedByTurn[liveTurnKey] ||
    prior.receipts !== input.receipts ||
    prior.expandedTurnKeys !== input.expandedTurnKeys ||
    prior.leavingTurnKeys !== input.leavingTurnKeys ||
    prior.liveReasoningId !== input.liveReasoningId ||
    prior.imageSources !== input.imageSources ||
    prior.typography !== input.typography ||
    prior.workers !== input.workers ||
    prior.openedPullRequests?.size ||
    input.openedPullRequests?.size ||
    prior.unresolvedRowIds?.size ||
    input.unresolvedRowIds?.size ||
    prior.subagentHeads?.length ||
    input.subagentHeads?.length ||
    !endsInLiveResponse(built.slots, liveTurnKey)
  ) {
    return undefined
  }
  const start = turnKeys.indexOf(liveTurnKey)
  const opener = messages[start]
  if (
    start <= 0 ||
    start >= rows.length ||
    opener?.role !== 'user' ||
    opener.id !== liveTurnKey ||
    opener.from ||
    opener.automationRun ||
    opener.unsent ||
    opener.mergedInto ||
    input.receipts.has(opener.id)
  ) {
    return undefined
  }
  for (let index = 0; index < rows.length; index++) {
    if (messages[index] !== rows[index] || turnKeys[index] !== prior.turnKeys[index]) {
      return undefined
    }
  }
  for (let index = start; index < messages.length; index++) {
    if (turnKeys[index] !== liveTurnKey || isNativeChatMioCard(messages[index]!)) {
      return undefined
    }
  }
  const boundary = built.slots.findLastIndex((slot) => slot.turnKey !== liveTurnKey) + 1
  const first = built.slots[boundary]
  if (
    first?.kind !== 'message' ||
    first.message !== opener ||
    !first.drawsMessage ||
    first.followsActivity ||
    first.barMeetsCompaction
  ) {
    return undefined
  }
  const live = buildNativeChatTranscript(
    {
      ...input,
      forkOffer: undefined,
      messages: messages.slice(start),
      turnKeys: turnKeys.slice(start)
    },
    translate
  )
  if (!endsInLiveResponse(live.slots, liveTurnKey)) {
    return undefined
  }
  const slots = built.slots.slice(0, boundary).concat(live.slots)
  return { slots, quietTurnKeys: built.quietTurnKeys, forkPoint: transcriptForkPoint(slots, input) }
}
