import { createVoidListeners } from '../../../../../src/shared/events/void-listeners'
import { useSyncExternalStore } from 'react'

export type LiveInputCapture = ReturnType<typeof createLiveInputCapture>

// Held outside React state so a keystroke re-renders only the field that reads it, not the session.
export function createLiveInputCapture() {
  let text = ''
  const { notify, subscribe } = createVoidListeners()
  return {
    get: () => text,
    set: (next: string) => {
      if (next === text) {
        return
      }
      text = next
      notify()
    },
    subscribe
  }
}

export function useLiveInputCaptureText(capture: LiveInputCapture): string {
  return useSyncExternalStore(capture.subscribe, capture.get)
}
