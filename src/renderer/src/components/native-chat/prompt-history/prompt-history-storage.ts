import {
  committedTransaction,
  indexedDbConnection,
  settledRequest
} from '@/app-shell/storage/indexeddb-connection'
import {
  parseStoredNativeChatComposerDraft,
  type StoredNativeChatComposerDraft
} from '../drafts/native-chat-composer-draft-storage'
import { isRecord } from '../../../../../shared/validation/is-record'

const MAX_SENT_PROMPTS = 50

export type SentPrompt = {
  readonly id: string
  readonly draft: StoredNativeChatComposerDraft
  /** Local files the task names, which a remote host still needs uploaded. */
  readonly stagedPaths: readonly string[]
  /** Long pastes by id: their files are deleted after a week when no chat claims them. */
  readonly pastedTexts?: Readonly<Record<string, string>>
  /** The project, workspace or agent it was sent to. */
  readonly sentTo?: string
}

const STORE = 'prompts'
let connect: (() => Promise<IDBDatabase>) | undefined
const memoryFallback = new Map<string, readonly SentPrompt[]>()

function database(): Promise<IDBDatabase> {
  connect ??= indexedDbConnection(indexedDB, 'mio-prompt-history', 1, (db) => {
    db.createObjectStore(STORE)
  })
  return connect()
}

function parsePrompts(value: unknown): SentPrompt[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.flatMap((entry: unknown): SentPrompt[] => {
    const draft = isRecord(entry) ? parseStoredNativeChatComposerDraft(entry.draft) : null
    if (!isRecord(entry) || typeof entry.id !== 'string' || !draft) {
      return []
    }
    const { id, sentTo, stagedPaths, pastedTexts } = entry
    return [
      {
        id,
        draft,
        stagedPaths: Array.isArray(stagedPaths)
          ? stagedPaths.filter((path): path is string => typeof path === 'string')
          : [],
        ...(isRecord(pastedTexts)
          ? {
              pastedTexts: Object.fromEntries(
                Object.entries(pastedTexts).filter(
                  (paste): paste is [string, string] => typeof paste[1] === 'string'
                )
              )
            }
          : {}),
        ...(typeof sentTo === 'string' ? { sentTo } : {})
      }
    ]
  })
}

export async function readSentPrompts(profileId: string): Promise<SentPrompt[]> {
  if (typeof indexedDB === 'undefined') {
    return parsePrompts(memoryFallback.get(profileId))
  }
  const store = (await database()).transaction(STORE, 'readonly').objectStore(STORE)
  return parsePrompts(await settledRequest(store.get(profileId)))
}

/** Reads and writes in one transaction, so two windows never drop each other's prompts. */
export async function changeSentPrompts(
  profileId: string,
  apply: (prompts: SentPrompt[]) => readonly SentPrompt[]
): Promise<readonly SentPrompt[]> {
  if (typeof indexedDB === 'undefined') {
    const next = apply(parsePrompts(memoryFallback.get(profileId))).slice(0, MAX_SENT_PROMPTS)
    memoryFallback.set(profileId, next)
    return next
  }
  const transaction = (await database()).transaction(STORE, 'readwrite')
  const done = committedTransaction(transaction)
  const store = transaction.objectStore(STORE)
  const read = store.get(profileId)
  let next: readonly SentPrompt[] = []
  read.onsuccess = () => {
    next = apply(parsePrompts(read.result)).slice(0, MAX_SENT_PROMPTS)
    store.put(next, profileId)
  }
  await done
  return next
}
