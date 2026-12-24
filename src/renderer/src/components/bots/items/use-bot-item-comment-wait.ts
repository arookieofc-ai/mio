import { useEffect, useState, useSyncExternalStore } from 'react'
import { useNow } from '@/lib/window-activity/use-now'
import { useTranslate } from '@/i18n/use-translate'
import { botTarget, type BotOnHost } from '@/lib/bot-hosts'
import type { BotItem, BotItemEvent } from '../../../../../shared/bots/bot-items'
import {
  botItemCommentMailOf,
  botItemCommentWaitText
} from '../../../../../shared/bots/bot-item-comment-wait'
import { useSessionFeed } from '../../native-chat/session/status/structured-agent-session-status-hooks'

const SENDING_CUE_DELAY_MS = 1000

/** True a second after the comment was sent, so a quick answer never shows a wait for itself. */
function useBotItemSendingCue(showAt: number): boolean {
  const [shown, setShown] = useState(() => Date.now() >= showAt)
  useEffect(() => {
    if (shown) {
      return
    }
    const timer = setTimeout(() => setShown(true), showAt - Date.now())
    return () => clearTimeout(timer)
  }, [showAt, shown])
  return shown
}

const COMMENT_WAIT_HOLD_MS = 1000

/** Keeps the line a second after it ends: between two replies a chat has nothing to say for a moment. */
function useBotItemCommentWaitHold(text: string | null): string | null {
  const [held, setHeld] = useState(text)
  if (text !== null && text !== held) {
    setHeld(text)
  }
  useEffect(() => {
    if (text !== null || held === null) {
      return
    }
    const timer = setTimeout(() => setHeld(null), COMMENT_WAIT_HOLD_MS)
    return () => clearTimeout(timer)
  }, [text, held])
  return text ?? held
}

/** What the chat that has this comment is doing, a second after it was sent. */
export function useBotItemCommentWait(
  bot: BotOnHost,
  item: BotItem,
  comment: BotItemEvent,
  sentHere: boolean
): string | null {
  const t = useTranslate()
  const now = useNow(60_000)
  const mail = botItemCommentMailOf(item, comment)
  const sessionId = mail?.sessionId ?? ''
  const { feed, subscribe } = useSessionFeed(sessionId, botTarget(bot))
  // A paired host's clock can differ from this one's.
  const [showAt] = useState(
    () => (sentHere ? Date.now() : Math.min(comment.at, Date.now())) + SENDING_CUE_DELAY_MS
  )
  const shown = useBotItemSendingCue(showAt)
  const text = useSyncExternalStore(subscribe, () =>
    botItemCommentWaitText(mail, comment.at, feed.getSnapshot().get(sessionId), now, t)
  )
  return useBotItemCommentWaitHold(shown ? text : null)
}
