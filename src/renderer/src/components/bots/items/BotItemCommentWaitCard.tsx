// Where the answer to the owner's newest comment will show: until then, a faint card with the agent's
// picture and what its chat is doing. The answer's card opens in its place.
import { useEffect, useState } from 'react'
import { cn } from '@/lib/class-names'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem, BotItemEvent } from '../../../../../shared/bots/bot-items'
import { BotAvatar } from '../BotAvatar'
import { useBotItemCommentWait } from './use-bot-item-comment-wait'

// Stepped: a wait can last an hour, and each step is one small repaint.
const SHIMMER = 'shimmer shimmer-duration-2400 shimmer-steps-30 motion-reduce:animate-none'

export function BotItemCommentWaitCard({
  bot,
  item,
  comment,
  held,
  onShown
}: {
  bot: Bot
  item: BotItem
  comment: BotItemEvent
  /** The comment was sent in this view: the card's room is there with it, so nothing moves later. */
  held: boolean
  onShown: (commentId: string) => void
}): React.JSX.Element {
  const text = useBotItemCommentWait(bot, item, comment, held)
  const [lastText, setLastText] = useState(text)
  if (text !== null && text !== lastText) {
    setLastText(text)
  }
  const waiting = text !== null
  useEffect(() => {
    if (waiting) {
      onShown(comment.id)
    }
  }, [waiting, onShown, comment.id])
  return (
    <div role="status" ref={observeOffscreenAnimation}>
      {held || lastText !== null ? (
        // With nothing to say, one line's room stays, over the rail from the comment's edge.
        <div className={cn('relative', !waiting && '-mt-1.5 bg-sidebar pt-1.5')}>
          <div
            aria-hidden={!waiting}
            className={cn(
              'transition-opacity duration-240 motion-reduce:transition-none',
              !waiting && 'opacity-0'
            )}
          >
            <div className="relative -mx-2 my-1 rounded-[10px] bg-sidebar">
              <div className="flex min-w-0 items-start gap-2 rounded-[10px] bg-foreground/[0.032] px-2 py-1.5 text-xs text-muted-foreground inset-ring inset-ring-foreground/[0.045] dark:bg-muted">
                <div className="flex min-w-0 flex-auto items-center gap-2">
                  <span className="size-5 shrink-0">
                    <BotAvatar bot={bot} className="size-5 rounded text-2xs" />
                  </span>
                  <span
                    key={lastText}
                    className="min-w-0 text-[13px] leading-5 duration-240 animate-in fade-in-0 motion-reduce:animate-none"
                  >
                    <span className={waiting ? SHIMMER : undefined}>{lastText}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
