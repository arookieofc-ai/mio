import { useLayoutEffect } from 'react'

type OverviewScope = 'mio' | 'all'

export function useUsageObservation(
  observe: (query?: { scope: OverviewScope; range: 'all' }) => () => void,
  overviewScope?: OverviewScope
): void {
  // Clear mismatched snapshots before a newly selected tab can paint them.
  useLayoutEffect(
    () => observe(overviewScope ? { scope: overviewScope, range: 'all' } : undefined),
    [observe, overviewScope]
  )
}
