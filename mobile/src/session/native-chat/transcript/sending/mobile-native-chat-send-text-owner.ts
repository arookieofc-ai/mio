import type { MobileNativeChatSendIntent } from '../../composer/delivery/mobile-native-chat-send'
import type { MobileNativeChatDraftSendActions } from '../../composer/drafts/use-mobile-native-chat-drafts'

type Restore = MobileNativeChatDraftSendActions['restoreRejectedDraft']

/** Who gets a send's text back if it doesn't land: the composer for a typed send, its queue for a queued one. */
export function nativeChatSendTextOwner(
  intent: MobileNativeChatSendIntent | undefined,
  restore: Restore | null
) {
  return {
    // Text that lives nowhere else is saved in flight and handed back.
    owned: restore !== null || intent?.queued !== undefined,
    skillOrigin: intent?.queued?.skillOrigin,
    giveBack: (...args: Parameters<Restore>) => {
      restore?.(...args)
      intent?.onHandBack?.()
    }
  }
}
