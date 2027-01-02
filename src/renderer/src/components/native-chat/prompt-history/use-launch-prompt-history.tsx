import {
  useCallback,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '../drafts/native-chat-composer-draft-store'
import { useSentPrompts } from './prompt-history'
import { LaunchPromptHistory } from './LaunchPromptHistory'

/** Recent prompts for an empty launch prompt box: a button in its corner, or the up arrow. */
export function useLaunchPromptHistory(
  draftScopeKey: string,
  disabled: boolean,
  onFocusEditor: () => void
): {
  button: ReactNode
  visible: boolean
  onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => void
} {
  const prompts = useSentPrompts(true)
  const subscribeDraft = useCallback(
    (listener: () => void) => subscribeToNativeChatComposerDraft(draftScopeKey, listener),
    [draftScopeKey]
  )
  const blank = useSyncExternalStore(subscribeDraft, () => {
    const { text, images } = readNativeChatComposerDraft(draftScopeKey)
    return text === '' && images.length === 0
  })
  const [asked, setAsked] = useState(false)
  const visible = blank && !disabled && prompts.length > 0
  const open = asked && visible
  if (asked && !visible) {
    setAsked(false)
  }
  return {
    visible,
    button: (
      <LaunchPromptHistory
        draftScopeKey={draftScopeKey}
        prompts={prompts}
        visible={visible}
        open={open}
        onOpenChange={setAsked}
        onFocusEditor={onFocusEditor}
      />
    ),
    onKeyDownCapture: (event) => {
      if (
        event.key !== 'ArrowUp' ||
        !visible ||
        event.defaultPrevented ||
        event.shiftKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isImeOwnedKeyboardEvent(event) ||
        !(event.target instanceof Element) ||
        !event.target.closest('[data-native-chat-prompt-editor]')
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      setAsked(true)
    }
  }
}
