import { useEffect } from 'react'
import { create } from 'zustand'

/** Fewer threads than this are easy to scan without groups. */
export const MIN_THREADS_WORTH_GROUPING = 3

export const useThreadsWorthGrouping = create<boolean>(() => false)

/** Told by the visible thread list, which alone knows what its filters leave. */
export function useReportThreadsWorthGrouping(visible: boolean, openThreadCount: number): void {
  const worthGrouping = visible && openThreadCount >= MIN_THREADS_WORTH_GROUPING
  useEffect(() => {
    if (!worthGrouping) {
      return
    }
    useThreadsWorthGrouping.setState(true)
    return () => useThreadsWorthGrouping.setState(false)
  }, [worthGrouping])
}
