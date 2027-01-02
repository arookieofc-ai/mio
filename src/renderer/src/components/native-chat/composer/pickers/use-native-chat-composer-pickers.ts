import { useNativeChatComposerCommandPicker } from './use-native-chat-composer-command-picker'
import { useNativeChatComposerMentions } from '../../native-chat-composer-room'
import type { NativeChatComposerNotice } from '../controls/native-chat-composer-notice'

export function useNativeChatComposerPickers(
  args: Parameters<typeof useNativeChatComposerCommandPicker>[0],
  _scope: string,
  notices: readonly NativeChatComposerNotice[]
) {
  const { room, terminalTabId, draft, structuredTransport, caret } = args
  const { picker, mioCommands, sideChat } = useNativeChatComposerCommandPicker(args)
  const mentions = useNativeChatComposerMentions(room, draft, picker, {
    terminalTabId,
    structuredWorktreeId: structuredTransport?.worktreeId,
    caret,
    notices
  })
  return { picker, mioCommands, sideChat, mentions }
}
