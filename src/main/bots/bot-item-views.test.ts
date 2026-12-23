import { afterEach, describe, expect, it } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { botItemViewsFromRows, type BotItemViewDeps } from './bot-item-views'
import { ensureKeptWaitingAsks } from './bot-item-waiting-ask-keep'
import type { BotItemBotActor, BotItemOwnerActor } from './bot-items-input'
import { migrateBotItems } from './bot-items-schema'
import { BotItemsStore } from './bot-items-store'

const NOW = 1_800_000_000_000
const AGENT: BotItemBotActor = { kind: 'bot', botId: 'bot-1', chatId: 'chat-1' }
const OWNER: BotItemOwnerActor = { kind: 'owner' }
const stores: BotItemsStore[] = []
afterEach(() => stores.splice(0).forEach((store) => store.dispose()))

function makeStore(): { store: BotItemsStore; db: SyncDatabase } {
  const db = new SyncDatabase(':memory:')
  migrateBotItems(db)
  ensureKeptWaitingAsks(db)
  const store = new BotItemsStore(db, false)
  stores.push(store)
  return { store, db }
}

const DEPS = {
  join: {
    readLinkedWorkers: async () => new Map(),
    linkView: () => {
      throw new Error('no links')
    }
  },
  bots: () => [],
  owningChat: () => ({ id: 'chat-1', kind: 'home', title: null })
} satisfies BotItemViewDeps

describe('botItemViewsFromRows', () => {
  it('caps the snippet for desktop summaries and omits it otherwise', async () => {
    const { store } = makeStore()
    const longMarkdown = `# Heading\n\n**Bold** details with [link](https://example.com) ${'extra '.repeat(80)}`
    const { uid } = store.add(
      {
        ownerBotId: AGENT.botId,
        chatId: AGENT.chatId,
        source: { kind: 'home', title: null },
        title: 'Sample item',
        description: longMarkdown,
        status: 'working',
        links: []
      },
      AGENT,
      NOW
    )
    const item = store.get(uid)!
    const rows = store.viewRows([uid])

    const [desktop] = await botItemViewsFromRows(DEPS, [item], rows, true, true)
    expect(desktop!.description).toBeNull()
    expect(desktop!.descriptionSnippet).toBeDefined()
    expect(desktop!.descriptionSnippet!.startsWith('Heading Bold details with link')).toBe(true)
    expect(desktop!.descriptionSnippet!.length).toBeLessThanOrEqual(240)

    const [withoutSnippet] = await botItemViewsFromRows(DEPS, [item], rows, true, false)
    expect(withoutSnippet!.description).toBeNull()
    expect(withoutSnippet!.descriptionSnippet).toBeUndefined()

    const [full] = await botItemViewsFromRows(DEPS, [item], rows, false, true)
    expect(full!.description).toBe(longMarkdown)
    expect(full!.descriptionSnippet).toBeUndefined()
  })

  it('marks a multi-question ask partiallyAnswered only after an owner answer', async () => {
    const { store, db } = makeStore()
    const { uid } = store.add(
      {
        ownerBotId: AGENT.botId,
        chatId: AGENT.chatId,
        source: { kind: 'home', title: null },
        title: 'Two-part release check',
        status: 'working',
        links: []
      },
      AGENT,
      NOW
    )
    store.set(
      uid,
      {
        status: 'needs_you',
        ask: {
          questions: [
            { prompt: 'Merge wording?', options: [{ label: 'Merge' }, { label: 'Hold' }] },
            { prompt: 'Tag build?', options: [{ label: 'Tag' }, { label: 'Wait' }] }
          ]
        }
      },
      AGENT,
      NOW + 1000
    )
    const askedEventId = store.get(uid)!.questionEvent!
    const fresh = async () => {
      const [view] = await botItemViewsFromRows(
        DEPS,
        [store.get(uid)!],
        store.viewRows([uid]),
        true,
        true
      )
      return view!
    }

    expect((await fresh()).question?.partiallyAnswered).toBeUndefined()

    store.ownerComment(uid, 'Checking now', OWNER, [], NOW + 1500, undefined, undefined, true)
    expect((await fresh()).question?.partiallyAnswered).toBeUndefined()

    store.ownerComment(
      uid,
      'Merge wording? → Merge',
      OWNER,
      [],
      NOW + 2000,
      undefined,
      askedEventId
    )
    db.prepare("UPDATE items SET status = 'needs_you', question_event = ? WHERE uid = ?").run(
      askedEventId,
      uid
    )
    expect((await fresh()).question?.partiallyAnswered).toBe(true)

    store.set(
      uid,
      {
        status: 'needs_you',
        ask: {
          questions: [
            { prompt: 'Ship tonight?', options: [{ label: 'Ship' }, { label: 'Wait' }] },
            { prompt: 'Announce it?', options: [{ label: 'Announce' }, { label: 'Hold' }] }
          ]
        }
      },
      AGENT,
      NOW + 3000
    )
    expect((await fresh()).question?.partiallyAnswered).toBeUndefined()
  })
})
