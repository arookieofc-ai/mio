import { useEffect, useState } from 'react'

export type MobileNativeChatPinnedTurn = {
  /** A sent row is pinned and its turn has not settled. */
  active: () => boolean
  pin: () => void
  clear: () => void
  /** Ends the pin as its turn settling does. */
  release: () => void
  /** The reader's latest distance from the end, read when the turn settles. */
  sawEnd: (fromEnd: number) => void
}

/** A sent message no turn answers by then (a command, a dropped send) stops holding the view. */
const TURN_START_MS = 30_000

// Until the pinned turn settles, reaching the end by hand must not start following; after it, a reader still at the end follows again.
export function useMobileNativeChatPinnedTurn(
  turnLive: boolean,
  follow: () => void
): MobileNativeChatPinnedTurn {
  // PageList reads active() through pinnedTurn; bumping draws the turn-settled commit that drops its room.
  const [, redraw] = useState(0)
  const [state] = useState(() => {
    const s: {
      pinned: { sawLive: boolean } | null
      fromEnd: number
      live: boolean
      follow: () => void
      timer: ReturnType<typeof setTimeout> | null
    } = { pinned: null, fromEnd: 0, live: turnLive, follow, timer: null }
    const clear = (): void => {
      if (!s.pinned) {
        return
      }
      s.pinned = null
      redraw((n) => n + 1)
      if (s.timer !== null) {
        clearTimeout(s.timer)
        s.timer = null
      }
    }
    const release = (): void => {
      if (!s.pinned) {
        return
      }
      clear()
      if (s.fromEnd <= 1) {
        s.follow()
      }
    }
    const turn: MobileNativeChatPinnedTurn = {
      active: () => s.pinned !== null,
      pin: () => {
        if (s.timer !== null) {
          clearTimeout(s.timer)
          s.timer = null
        }
        const pinned = { sawLive: s.live }
        if (!s.pinned) {
          redraw((n) => n + 1)
        }
        s.pinned = pinned
        s.timer = setTimeout(() => {
          s.timer = null
          if (s.pinned === pinned && !pinned.sawLive) {
            release()
          }
        }, TURN_START_MS)
      },
      clear,
      release,
      sawEnd: (fromEnd) => {
        s.fromEnd = fromEnd
      }
    }
    return { s, turn }
  })
  useEffect(() => {
    const { s, turn } = state
    s.live = turnLive
    s.follow = follow
    if (!s.pinned) {
      return
    }
    if (turnLive) {
      s.pinned.sawLive = true
    } else if (s.pinned.sawLive) {
      turn.release()
    }
  }, [turnLive, follow, state])
  useEffect(() => {
    const { s } = state
    return () => {
      s.pinned = null
      if (s.timer !== null) {
        clearTimeout(s.timer)
      }
    }
  }, [state])
  return state.turn
}
