import { Suspense, useEffect } from 'react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store/index'
import { useThreadsWorthGrouping } from './threads-worth-grouping'

const ThreadsStatusTipCard = lazy(() =>
  import('./ThreadsStatusTipCard').then((module) => ({ default: module.ThreadsStatusTipCard }))
)

function answer(accept: boolean): void {
  const state = useAppStore.getState()
  state.markThreadsStatusTipSeen()
  if (accept) {
    state.setAgentsGroupBy('status')
  }
}

/** One-time tip for people looking at the Threads/Agents list without grouping it by status; mounted once in the main window. */
export function ThreadsStatusTipHost({
  suppressed = false
}: {
  suppressed?: boolean
}): React.JSX.Element | null {
  const seen = useAppStore((s) => s.threadsStatusTipSeen)
  const grouped = useAppStore((s) => s.agentsGroupBy === 'status')
  const threadsView = useAppStore(
    (s) =>
      s.activeView === 'activity' ||
      (s.activeView === 'terminal' && s.sidebarOpen && s.sidebarBody === 'agents')
  )
  const busy = useAppStore(
    (s) =>
      s.activeContextualTourId !== null ||
      s.activeModal !== 'none' ||
      s.contextualToursOnboardingVisible ||
      s.worktreeCardsIntroChoice !== null
  )
  const worthGrouping = useThreadsWorthGrouping()
  const desktop = !isPairedWebClientWindow()
  // Whoever found the option needs no tip after switching away from it.
  const found = desktop && threadsView && grouped && !seen
  useEffect(() => {
    if (found) {
      useAppStore.getState().markThreadsStatusTipSeen()
    }
  }, [found])
  const shown = !suppressed && desktop && !seen && threadsView && !grouped && worthGrouping && !busy
  return shown ? (
    <Suspense fallback={null}>
      <ThreadsStatusTipCard onAccept={() => answer(true)} onDismiss={() => answer(false)} />
    </Suspense>
  ) : null
}
