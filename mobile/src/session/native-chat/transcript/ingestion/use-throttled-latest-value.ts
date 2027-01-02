import { useEffect, useRef, useState } from 'react'

/** Rate-limits a rapidly-changing value to at most one emit per `intervalMs`
 *  while always surfacing the latest value. OpenCode publishes a streaming
 *  assistant frame per part; unthrottled, each re-parses the whole bubble. */
export function useThrottledLatestValue<T>(value: T, intervalMs: number): T {
  const [throttled, setThrottled] = useState(value)
  const [wasNull, setWasNull] = useState(value == null)
  const lastEmitRef = useRef(0)

  let current = throttled
  if (value == null) {
    // Turn ended: drop any trailing emit and reset so the next stream's first
    // frame shows at once instead of the stale bubble lingering.
    if (!wasNull) {
      setWasNull(true)
    }
    current = value
  } else if (wasNull) {
    setWasNull(false)
    current = value
    setThrottled(value)
  }

  const pending = value != null && !Object.is(value, current)

  useEffect(() => {
    if (value == null) {
      lastEmitRef.current = 0
      return
    }
    if (!pending) {
      lastEmitRef.current = Date.now()
      return
    }
    const remaining = Math.max(0, intervalMs - (Date.now() - lastEmitRef.current))
    const timer = setTimeout(() => {
      lastEmitRef.current = Date.now()
      setThrottled(value)
    }, remaining)
    return () => clearTimeout(timer)
  }, [value, intervalMs, pending])

  return current
}
