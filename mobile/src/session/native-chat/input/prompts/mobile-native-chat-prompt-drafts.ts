import { useState } from 'react'
import { setBoundedScopeCacheEntry } from '../../../../../../src/shared/native-chat/input/composer/native-chat-scope-cache'
import type { MobileNativeChatAskDrafts } from './use-mobile-native-chat-ask-answers'

type PromptDraft = Pick<MobileNativeChatAskDrafts, 'saved'> & {
  /** When the wait this draft answers began. */
  startedAt?: number | null
}

// In memory for this app session, as an answer card is kept.
const drafts = new Map<string, PromptDraft>()

/** `chat` names the chat on its host, and the rest identifies one prompt occurrence. */
export function mobileNativeChatPromptDraftKey(
  chat: string,
  ...occurrence: readonly (string | number | null)[]
): string {
  return `${chat}\0${JSON.stringify(occurrence)}`
}

/** The draft under `key`, unless it answers an earlier wait. Null means the wait's start is unknown. */
function held(key: string, startedAt: number | null): PromptDraft | undefined {
  const draft = drafts.get(key)
  const asked = draft?.startedAt ?? null
  return startedAt === null || asked === null || asked === startedAt ? draft : undefined
}

function save(key: string, change: PromptDraft, startedAt: number | null = null): void {
  const draft = held(key, startedAt)
  setBoundedScopeCacheEntry(drafts, key, {
    ...draft,
    ...change,
    startedAt: startedAt ?? draft?.startedAt
  })
}

/** An ask card's unsent answers under `key`, read when the card mounts. */
export function mobileNativeChatAskDrafts(
  key: string | undefined,
  startedAt: number | null = null
): MobileNativeChatAskDrafts | undefined {
  return key === undefined
    ? undefined
    : {
        get saved() {
          return held(key, startedAt)?.saved
        },
        onChange: (saved) => save(key, { saved }, startedAt)
      }
}

/**
 * Remounts an ask when its wait start proves that the draft shown before reconnect belonged to an
 * earlier occurrence. Edits made while the new wait's start is still unknown keep their card.
 */
export function useMobileNativeChatAskCardOccurrence(
  key: string | undefined,
  startedAt: number | null
): number {
  const saved = key === undefined ? undefined : drafts.get(key)?.saved
  const [card, setCard] = useState({ key, startedAt, saved, occurrence: 0 })
  if (card.key === key && card.startedAt === startedAt) {
    return card.occurrence
  }
  const showsEarlierWait =
    key !== undefined &&
    card.key === key &&
    card.startedAt === null &&
    card.saved === saved &&
    drafts.has(key) &&
    held(key, startedAt) === undefined
  const occurrence = card.occurrence + (showsEarlierWait ? 1 : 0)
  setCard({ key, startedAt, saved, occurrence })
  return occurrence
}

/** The host took the answer. */
export function dropMobileNativeChatPromptDraft(key: string | undefined): void {
  if (key !== undefined) {
    drafts.delete(key)
  }
}
