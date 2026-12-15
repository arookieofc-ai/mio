import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RestartContinuationBatchResult } from '../runs/native-chat-restart-continuation-chunks'
import { settledResumeRun, type ResumeRun } from '../runs/native-chat-resume-run'
import type { NativeChatRestartOffer } from './native-chat-restart-host-offer'
import { remoteLaunchClean } from './native-chat-remote-restart-offer'

/** A server's launch that brought every agent back, or couldn't be followed, reports nothing. */
export function settleNativeChatRestartRun(
  target: RuntimeClientTarget,
  run: ResumeRun,
  outcomes: RestartContinuationBatchResult,
  hostTook: boolean,
  offer: NativeChatRestartOffer
): ResumeRun | null {
  const settled = settledResumeRun(
    run,
    new Set(outcomes.attempted),
    outcomes.skipped,
    outcomes.continued
  )
  const unfollowed = hostTook && outcomes.attempted.length === 0 && settled.entries.length === 0
  return unfollowed || remoteLaunchClean(target, settled, offer) ? null : settled
}
