import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useAppStore } from '@/store/index'
import {
  getWindowParkVisible,
  subscribeWindowParkVisibility
} from '../../window-activity/window-park-visibility'

/** Runs hibernation ticks while visible, or while hidden on the desktop main window once a completed agent waits. */
export function scheduleAgentHibernationTicks(
  intervalMs: number,
  tick: () => void | Promise<void>,
  onPause: () => void
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let stopped = false
  let unsubscribeStatuses: (() => void) | undefined
  const completed = new Set<string>()

  const clearTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  const scheduleNext = (): void => {
    if (stopped || !running || timer !== undefined) {
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      if (stopped || !running) {
        return
      }
      void Promise.resolve().then(tick).finally(scheduleNext)
    }, intervalMs)
  }

  const setRunning = (next: boolean): void => {
    if (next) {
      if (!running) {
        running = true
        scheduleNext()
      }
      return
    }
    if (running) {
      running = false
      clearTimer()
      onPause()
    }
  }

  // A locked host can stay occluded for days. Wake the minute timer only for completed sessions.
  const update = (keys: ReadonlySet<string> | null): void => {
    const { agentStatusByPaneKey } = useAppStore.getState()
    if (!keys) {
      completed.clear()
    }
    for (const key of keys ?? agentStatusByPaneKey.keys()) {
      const entry = agentStatusByPaneKey.get(key)
      if (entry?.state === 'done' && entry.providerSession) {
        completed.add(key)
      } else {
        completed.delete(key)
      }
    }
    setRunning(completed.size > 0)
  }

  const reconcile = (visible: boolean): void => {
    unsubscribeStatuses?.()
    unsubscribeStatuses = undefined
    // Mio runs the app shell only in its primary window; secondary windows use separate renderer entries.
    if (visible || isPairedWebClientWindow()) {
      setRunning(visible)
      return
    }
    unsubscribeStatuses = useAppStore.getState().agentStatusByPaneKey.subscribeChanges(update)
    update(null)
  }

  reconcile(getWindowParkVisible())
  const unsubscribeVisibility = subscribeWindowParkVisibility(() => {
    const visible = getWindowParkVisible()
    reconcile(visible)
    if (visible && !stopped) {
      void tick()
    }
  })
  return () => {
    stopped = true
    running = false
    clearTimer()
    unsubscribeStatuses?.()
    unsubscribeStatuses = undefined
    unsubscribeVisibility()
  }
}
