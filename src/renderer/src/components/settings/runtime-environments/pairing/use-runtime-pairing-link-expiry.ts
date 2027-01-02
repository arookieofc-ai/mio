import { useEffect, useEffectEvent, useState } from 'react'

export type RuntimePairingLinkExpiry = { kind: 'expires'; at: number } | { kind: 'expired' } | null

const WALL_CLOCK_RECHECK_MS = 15_000

/** A used link keeps working, so only an unused one reports its expiry. No auto-mint. */
export function useRuntimePairingLinkExpiry(args: {
  expiresAt: number | null
  used: boolean
  onExpired: () => void
}): RuntimePairingLinkExpiry {
  const { expiresAt, used, onExpired } = args
  const [expiredAt, setExpiredAt] = useState<number | null>(() =>
    expiresAt !== null && Date.now() >= expiresAt ? expiresAt : null
  )
  const fire = useEffectEvent(() => {
    setExpiredAt(expiresAt)
    // Reread grants: a link used just before expiry stays valid.
    onExpired()
  })
  useEffect(() => {
    if (typeof expiresAt !== 'number') {
      return
    }
    let timer: number | null = null
    const arm = (): void => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
      if (document.visibilityState === 'hidden') {
        return
      }
      timer = window.setTimeout(
        () => {
          timer = null
          if (Date.now() < expiresAt) {
            arm()
            return
          }
          fire()
        },
        Math.min(Math.max(0, expiresAt - Date.now()), WALL_CLOCK_RECHECK_MS)
      )
    }
    arm()
    document.addEventListener('visibilitychange', arm)
    window.addEventListener('focus', arm)
    return () => {
      document.removeEventListener('visibilitychange', arm)
      window.removeEventListener('focus', arm)
      if (timer !== null) {
        window.clearTimeout(timer)
      }
    }
  }, [expiresAt])
  if (typeof expiresAt !== 'number' || used) {
    return null
  }
  return expiredAt === expiresAt ? { kind: 'expired' } : { kind: 'expires', at: expiresAt }
}
