import { BOT_ITEM_ACTIVITY_MARKS_PER_BOT } from '../../../../shared/bots/bot-item-activity-marks'
import { BotItemsOwnerMark } from '../../../../shared/rpc-contract/bots-items-params'
import { getProfileUserDataPath } from '../../../mio-profiles/profile-storage-paths'
import type { BotItemsRemote } from '../../../bots/bot-items-ops'
import { defineMethod } from '../core'
import { botItemOwnerActor } from './bots-caller-gates'

const pendingWrites = new Map<string, Promise<void>>()
const unanswered = new WeakMap<BotItemsRemote, Set<string>>()

async function withMarkWrite<T>(botId: string, write: () => Promise<T>): Promise<T> {
  const run = (pendingWrites.get(botId) ?? Promise.resolve()).then(write)
  const tail = run.then(
    () => {},
    () => {}
  )
  pendingWrites.set(botId, tail)
  try {
    return await run
  } finally {
    if (pendingWrites.get(botId) === tail) {
      pendingWrites.delete(botId)
    }
  }
}

async function readMarkFacts(store: BotItemsRemote, botId: string, uids: string[]) {
  const waiting = unanswered.get(store) ?? new Set<string>()
  if (waiting.has(botId)) {
    throw new Error('mobile_item_clear_unverified')
  }
  unanswered.set(store, waiting)
  const rows = store.markFacts(botId, uids).finally(() => waiting.delete(botId))
  waiting.add(botId)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      rows,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('mobile_item_clear_unverified')), 1000)
        timer.unref?.()
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

export const BOT_ITEM_OWNER_MARK_METHOD = defineMethod({
  name: 'bots.items.owner.mark',
  permission: 'workspace',
  params: BotItemsOwnerMark,
  handler: async ({ botId, marks }, context) => {
    botItemOwnerActor(context)
    const [uid, mark] = Object.entries(marks)[0]!
    const { runtime } = context
    const profile = getProfileUserDataPath()
    const host = runtime.botItems
    return withMarkWrite(botId, async () => {
      if (profile !== getProfileUserDataPath() || host !== runtime.botItems) {
        throw new Error('mobile_item_clear_unverified')
      }
      const saved = runtime.bots.list().find((bot) => bot.id === botId)?.itemActivityMarks ?? {}
      const keys = Object.keys(saved)
      const prune = keys.length >= BOT_ITEM_ACTIVITY_MARKS_PER_BOT && !Object.hasOwn(saved, uid)
      const uids = prune ? [...keys, uid] : [uid]
      const store = host.store(false)
      const revision = host.itemWrites.itemsRevision(uids)
      const rows = await readMarkFacts(store, botId, uids)
      const active = new Map(
        rows
          .filter((item) => item.status === 'needs_you')
          .map((item) => [item.uid, item.othersLastEventId])
      )
      if (mark.cleared > (active.get(uid) ?? 0)) {
        throw new Error('mobile_item_clear_unverified')
      }
      const bot = await runtime.bots.update(botId, (current) => {
        if (
          profile !== getProfileUserDataPath() ||
          host !== runtime.botItems ||
          !host.itemWrites.itemsUnchanged(revision) ||
          store !== host.store(false)
        ) {
          throw new Error('mobile_item_clear_unverified')
        }
        const next = { ...current.itemActivityMarks }
        // Make room only for items the same snapshot proves have left Needs you.
        if (prune) {
          for (const key of keys) {
            if (!active.has(key)) {
              delete next[key]
            }
          }
        }
        if (
          !Object.hasOwn(next, uid) &&
          Object.keys(next).length >= BOT_ITEM_ACTIVITY_MARKS_PER_BOT
        ) {
          throw new Error('mobile_item_mark_limit')
        }
        next[uid] = { ...next[uid], cleared: Math.max(mark.cleared, next[uid]?.cleared ?? 0) }
        return { itemActivityMarks: next }
      })
      return { marks: bot.itemActivityMarks ?? {} }
    })
  }
})
