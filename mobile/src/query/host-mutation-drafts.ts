import { createVoidListeners } from '../../../src/shared/events/void-listeners'
import { useSyncExternalStore } from 'react'

// Text a draft-mode write could not send yet. Page memory only: it outlives the sheet, not the app.
let drafts: ReadonlyMap<string, string> = new Map()
const { notify, subscribe } = createVoidListeners()

export function readHostMutationDraft(key: string): string | undefined {
  return drafts.get(key)
}

export function setHostMutationDraft(key: string, text: string | null): void {
  if (drafts.get(key) === (text ?? undefined)) {
    return
  }
  const next = new Map(drafts)
  if (text === null) {
    next.delete(key)
  } else {
    next.set(key, text)
  }
  drafts = next
  notify()
}

export function useHostMutationDrafts(): ReadonlyMap<string, string> {
  return useSyncExternalStore(subscribe, () => drafts)
}
