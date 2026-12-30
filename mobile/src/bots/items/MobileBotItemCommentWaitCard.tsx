// Where the answer to the newest comment will show: until then, the agent's picture and what its chat is
// doing, in the desktop's words. Its room is the answer card's first line, so the picture stays put.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Text, View } from 'react-native'
import {
  botItemCommentMailOf,
  botItemCommentWaitText
} from '../../../../src/shared/bots/bot-item-comment-wait'
import type { BotItem, BotItemEvent } from '../../../../src/shared/bots/bot-items'
import {
  SENDING_CUE_DELAY_MS,
  createBotItemCommentWaitHoldHook,
  createBotItemSendingCueHook
} from '../../../../src/shared/bots/bot-item-comment-wait-cue'
import { useOptionalHostProtocolGates } from '../../components/host-connection/host-protocol-gates-context'
import { useSharedNow } from '../../hooks/use-now'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { structuredAgentSessionHostSupport } from '../../session/native-chat/agent-session/mobile-structured-agent-session-host-support'
import { mobileStructuredSessionStatusFeed } from '../../session/native-chat/agent-session/mobile-structured-session-status-feed'
import { useThemedStyles } from '../../theme/themed-styles'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { MobileBotAvatarSource } from '../host-bot-row-facts'
import { MobileBotAvatar } from '../MobileBotAvatar'
import { botItemCommentCardStyles } from './MobileBotItemCommentCard'

const useBotItemSendingCue = createBotItemSendingCueHook({ useEffect, useState })
const useBotItemCommentWaitHold = createBotItemCommentWaitHoldHook({ useEffect, useState })
const noSubscription = (): (() => void) => () => {}

function useCommentWait(
  client: RpcClient | null,
  item: BotItem,
  comment: BotItemEvent,
  sentHere: boolean
): string | null {
  const t = useMobileTranslation()
  const now = useSharedNow(60_000)
  const capabilities = useOptionalHostProtocolGates()?.hostCapabilities
  const statusFeed = useMemo(
    () => structuredAgentSessionHostSupport(capabilities ?? []).statusFeed,
    [capabilities]
  )
  const mail = botItemCommentMailOf(item, comment)
  const feed = client && statusFeed && mail ? mobileStructuredSessionStatusFeed(client) : null
  const subscribe = useCallback(
    (listener: () => void) => (feed ? feed.subscribe(listener) : noSubscription()),
    [feed]
  )
  const read = (): string | null =>
    botItemCommentWaitText(
      mail,
      comment.at,
      mail && feed?.getSnapshot().get(mail.sessionId),
      now,
      t
    )
  const text = useSyncExternalStore(subscribe, read, read)
  // The computer's clock can differ from the phone's.
  const [showAt] = useState(
    () => (sentHere ? Date.now() : Math.min(comment.at, Date.now())) + SENDING_CUE_DELAY_MS
  )
  const shown = useBotItemSendingCue(showAt)
  return useBotItemCommentWaitHold(shown ? text : null)
}

export function MobileBotItemCommentWaitCard({
  client,
  item,
  comment,
  botAvatar,
  sentHere
}: {
  client: RpcClient | null
  item: BotItem
  comment: BotItemEvent
  botAvatar: MobileBotAvatarSource
  sentHere: boolean
}) {
  const styles = useThemedStyles(botItemCommentCardStyles)
  const text = useCommentWait(client, item, comment, sentHere)
  if (text === null) {
    return null
  }
  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <View
        style={styles.icon}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <MobileBotAvatar avatar={botAvatar} size={16} circular />
      </View>
      <View style={styles.body}>
        <Text style={styles.line}>{text}</Text>
      </View>
    </View>
  )
}
