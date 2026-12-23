import { useState } from 'react'
import { View } from 'react-native'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { nativeChatMessageCopyText } from '../../../../../../src/shared/native-chat/transcript/messages/native-chat-message-copy-text'
import { deriveNativeChatRowContent } from '../../../../../../src/shared/native-chat/transcript/row-content/native-chat-row-content'
import { MobileNativeChatRewindButton } from '../message-actions/MobileNativeChatRewindButton'
import { MobileNativeChatResponseActions } from '../message-actions/MobileNativeChatResponseActions'
import { MobileSourceCopyButton } from '../../../../components/code-presentation/MobileSourceCopyButton'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { stylesSheet } from './mobile-native-chat-message-styles'
import { useThemedStyles } from '../../../../theme/themed-styles'
import { Presence } from '../../../../components/motion/AutoHeight'

/** A reply's copy and ⋯ (its time, fork and the rest); your own message shows Rewind while the chat can, then Copy. */
export function MobileNativeChatMessageMeta({
  message,
  rewindable
}: {
  message: NativeChatMessage
  rewindable?: true
}): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  // A reply mounted while still streaming eases its actions in when the turn settles, instead of
  // pushing the reply up in one frame. History and replies mounted settled get no wrapper.
  const [drawnLive] = useState(message.role === 'assistant' && message.state === 'running')
  if (message.role === 'user') {
    // Desktop's copy beside Rewind, with the same words; an image-only message has none to copy.
    const copyText = nativeChatMessageCopyText(message)
    return rewindable || copyText.length > 0 ? (
      <View style={styles.meta}>
        <View style={styles.metaActions}>
          {rewindable ? <MobileNativeChatRewindButton itemId={message.id} /> : null}
          {/* Last, on the bubble's edge, so Rewind coming or going never moves it. */}
          {copyText.length > 0 ? (
            <MobileSourceCopyButton
              key={message.id}
              text={copyText}
              padded
              accessibilityLabel={t('chat.message.copyMessage', 'Copy message')}
            />
          ) : null}
        </View>
      </View>
    ) : null
  }
  // A row of tool work alone says nothing to act on; an image or visual reply still has ⋯.
  const content = deriveNativeChatRowContent(message.blocks)
  if (!content.hasText && !content.hasImages) {
    return null
  }
  const actions = (
    <View style={[styles.meta, styles.metaReply]}>
      <View style={styles.metaActions}>
        <MobileNativeChatResponseActions
          message={message}
          copyText={nativeChatMessageCopyText(message)}
        />
      </View>
    </View>
  )
  if (!drawnLive) {
    return actions
  }
  return <Presence>{message.state === 'running' ? null : actions}</Presence>
}
