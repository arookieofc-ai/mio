import { useNativeChatRoomSend } from '../../native-chat-room-send'
import { useEditorFollow } from '../controls/NativeChatEditorFollow'
import { useNativeChatPtyComposerSend } from './use-native-chat-pty-composer-send'
import {
  useNativeChatStructuredComposerSend,
  type UseNativeChatStructuredComposerSendArgs
} from './use-native-chat-structured-composer-send'

type ComposerDelivery = Omit<
  Parameters<typeof useNativeChatPtyComposerSend>[0],
  'imageAttachments' | 'appendEditorLocation'
> &
  Omit<UseNativeChatStructuredComposerSendArgs, 'appendEditorLocation'> & { canFollow: boolean }

export function useNativeChatComposerDelivery({ canFollow, ...args }: ComposerDelivery) {
  const follow = useEditorFollow(
    args.draftScopeKey,
    args.terminalTabId,
    args.structuredTransport,
    canFollow
  )
  const send = { ...args, appendEditorLocation: follow.append }
  const sendStructured = useNativeChatRoomSend(useNativeChatStructuredComposerSend(send))
  const sendPty = useNativeChatPtyComposerSend(send)
  return { sendPty, sendStructured, editorFollow: canFollow ? follow : undefined }
}
