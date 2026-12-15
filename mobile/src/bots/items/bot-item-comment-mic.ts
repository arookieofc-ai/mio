import { createContext } from 'react'
import type { MobileNativeChatMicProps } from '../../session/native-chat/composer/dictation/MobileNativeChatComposerMic'
import { focusMobileNativeChatTextDestination } from '../../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'

// The session screen's one dictation, for an item's comment box several sheets deep; none, no mic.
export const BotItemCommentMicContext = createContext<MobileNativeChatMicProps | null>(null)

/** The box takes dictation before the mic starts, as focusing it does. */
export function withBotItemCommentMicTarget(
  scope: string,
  run: (() => void) | undefined
): (() => void) | undefined {
  return (
    run &&
    (() => {
      focusMobileNativeChatTextDestination(scope)
      run()
    })
  )
}
