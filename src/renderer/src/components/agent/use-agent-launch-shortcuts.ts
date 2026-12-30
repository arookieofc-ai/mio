import type { KeyboardEvent } from 'react'
import { useAppStore } from '@/store'
import { isScreenSubmitShortcut } from '@/lib/keyboard/screen-submit-shortcut'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import {
  NATIVE_CHAT_SEND_BINDINGS,
  nativeChatEnterAction,
  nativeChatSendShortcut
} from '../../../../shared/native-chat/input/composer/native-chat-send-shortcut'
import { isMacPlatform } from '../native-chat/pane/routing/native-chat-shortcut'

export function useAgentLaunchShortcuts(withPrompt: boolean) {
  const shortcut = useAppStore((s) => (withPrompt ? nativeChatSendShortcut(s.settings) : 'enter'))
  return {
    bindings: NATIVE_CHAT_SEND_BINDINGS[shortcut],
    isAlternate: (event: KeyboardEvent) =>
      shortcut === 'enter'
        ? isScreenSubmitShortcut(event)
        : nativeChatEnterAction(event, shortcut, isMacPlatform()) === 'alternate' &&
          !isImeOwnedKeyboardEvent(event)
  }
}
