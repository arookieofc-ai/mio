import { useEffect } from 'react'
import { BackHandler } from 'react-native'
import { useLatestRefAlways } from '../hooks/use-latest-ref'

// True consumes, false falls through; null claims nothing.
export type BackClaim = (() => boolean) | null

// Hold native Back registration across fresh handler closures; the web sibling claims shell Back because RN Web’s BackHandler is inert.
export function useBackClaim(claim: BackClaim): void {
  // Update on commit before registering so replayed/discarded renders cannot replace the active handler.
  const latest = useLatestRefAlways(claim)
  const claimed = claim !== null

  useEffect(() => {
    if (!claimed) {
      return
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => latest.current?.() ?? false
    )
    return () => subscription.remove()
  }, [claimed])
}
