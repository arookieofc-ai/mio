import { useNativeChatComposerNotice } from '../../native-chat/composer/controls/use-native-chat-composer-notice'
import type { NativeChatComposerNotice } from '../../native-chat/composer/controls/native-chat-composer-notice'
import type { BotItemCommentAttachments } from './use-bot-item-comment-attachments'

/** The comment box's notices: the host's live outage row first, then what a paste or drop refused. */
export function useBotItemCommentNotices(
  access: BotItemCommentAttachments,
  scopeKey: string,
  draft: string
): {
  notices: readonly NativeChatComposerNotice[]
  setNotice: (text: string | null, errorText?: string) => void
} {
  return useNativeChatComposerNotice(undefined, access.hostNotice, scopeKey, draft)
}
