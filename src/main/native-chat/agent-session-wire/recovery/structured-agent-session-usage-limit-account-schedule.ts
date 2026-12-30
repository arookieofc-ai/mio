import {
  isNativeChatUsageLimitCutSchedulable,
  type NativeChatUsageLimitCut
} from '../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import { switchFreeIdentity, type SwitchReset } from './structured-agent-session-usage-limit-chain'
import type { UsageLimitAccountVerdict } from './structured-agent-session-usage-limit-account-types'
import type { UsageLimitAccountHold } from './structured-agent-session-usage-limit-account-verdict'

type Move = { cut: string; at: number }
type ScheduledCut = NativeChatUsageLimitCut &
  SwitchReset & { resetsAt: number; turnEndedAt: number }

export function withMovedCutReset<T extends NativeChatUsageLimitCut>(
  moved: Move | undefined,
  cut: T
): T & SwitchReset {
  return cut.resetsAt === undefined && moved?.cut === switchFreeIdentity(cut)
    ? { ...cut, resetsAt: moved.at, resetFromSwitch: true }
    : cut
}

export function isAccountHoldSchedulable(
  cut: NativeChatUsageLimitCut & SwitchReset,
  now: number,
  verdict: (cut: ScheduledCut) => { resetsAt: number }
): cut is ScheduledCut {
  return (
    isNativeChatUsageLimitCutSchedulable(cut, Number.NEGATIVE_INFINITY) &&
    isNativeChatUsageLimitCutSchedulable({ ...cut, ...verdict(cut) }, now)
  )
}

/** A free move to the selected account whose reset is due now, so the manual pick may send. */
export function isMovedCutDue(
  cut: NativeChatUsageLimitCut & SwitchReset,
  move: { cut: string; limitedUntil?: number } | undefined,
  now: number,
  verdict: (cut: ScheduledCut) => UsageLimitAccountVerdict
): boolean {
  const free = move?.cut === switchFreeIdentity(cut) && move.limitedUntil === undefined
  const hold = free && isAccountHoldSchedulable(cut, now, verdict) ? verdict(cut) : null
  return Boolean(
    hold &&
    !hold.unknownReset &&
    !hold.awaitingRoom &&
    !hold.awaitingResetReading &&
    hold.resetsAt <= now
  )
}

/** The verdict's reset has passed and its reading, when asked, is in hand. */
export function isAccountHoldReady(args: {
  hold: UsageLimitAccountVerdict
  record: UsageLimitAccountHold | undefined
  scope:
    | { account?: { refresh: (notWithinMs?: number) => boolean }; bootstrap?: () => boolean }
    | undefined
  now: number
  notBefore?: number
}): boolean {
  const { hold, record, scope, now, notBefore = 0 } = args
  if (hold.awaitingResetReading) {
    scope?.account?.refresh(15_000)
    return false
  }
  if (hold.awaitingRoom || hold.unknownReset) {
    if (hold.unknownReset) {
      // The poller may be idle (unfocused, no viewer), and only a reading with room ends this.
      scope?.account?.refresh(10 * 60_000)
    }
    return false
  }
  if (now < Math.max(hold.resetsAt + (hold.releasedByRoom ? 0 : 15_000), notBefore)) {
    return false
  }
  const refresh = scope?.account?.refresh ?? scope?.bootstrap
  if (hold.awaitingReading && record && refresh && record.refreshedFor !== hold.resetsAt) {
    if (refresh()) {
      record.refreshedFor = hold.resetsAt
    }
  }
  return !hold.awaitingReading
}
