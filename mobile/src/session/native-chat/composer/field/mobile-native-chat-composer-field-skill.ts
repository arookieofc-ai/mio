import type { RefObject } from 'react'
import type { TextInputProps, TextInputInstance } from 'react-native'
import { themedStyleSheet } from '../../../../theme/themed-styles'
import type {
  BotMentionDisplay,
  BotMentionSpan
} from '../menus/mobile-native-chat-bot-mention-display'

export type MobileNativeChatComposerFieldProps = Omit<
  TextInputProps,
  'value' | 'children' | 'onScroll' | 'style'
> & {
  value: string
  skillToken: string | null
  onKeyboardSubmit?: () => void
  /** The page's DOM paste event; native fields have none. */
  onWebPaste?: (event: ClipboardEvent) => void
  // Dictation heard so far, shown between the draft's halves without becoming part of its value.
  dictationPreview?: {
    before: string
    text: string
    after: string
    mentionSpans?: readonly BotMentionSpan[]
  } | null
  /** Attached photos; each `[Image #N]` naming one draws as a pill in the field copy. */
  imageCount?: number
  /** The host's bots, whose current name and picture a picked bot's pill shows. */
  mentionDisplay?: BotMentionDisplay
  ref?: RefObject<TextInputInstance | null>
}

// Use the field’s exact font so the web overlay and transparent textarea occupy identical space.
export const mobileNativeChatComposerSkillStylesSheet = themedStyleSheet((colors) => ({
  token: {
    color: colors.skillToken,
    backgroundColor: colors.skillTokenSurface
  },
  dictationPreview: {
    color: colors.textMuted
  }
}))
