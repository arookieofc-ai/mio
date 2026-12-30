import type * as React from 'react'

export const SENDING_CUE_DELAY_MS = 1000

export function createBotItemSendingCueHook({
  useEffect,
  useState
}: Pick<typeof React, 'useEffect' | 'useState'>) {
  // The caller keys the note by its deadline so a new attempt starts its own timer.
  return function useBotItemSendingCue(showAt: number): boolean {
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
}

const COMMENT_WAIT_HOLD_MS = 1000

export function createBotItemCommentWaitHoldHook({
  useEffect,
  useState
}: Pick<typeof React, 'useEffect' | 'useState'>) {
  /** Keeps the line a second after it ends: between two replies a chat has nothing to say for a moment. */
  return function useBotItemCommentWaitHold(text: string | null): string | null {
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
}
